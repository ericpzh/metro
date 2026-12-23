import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PieceBuilder, finishSlab, placeLocal } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { RAIL_SIGNAL_SCALE } from '../../../sim/constants.ts'
import { isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'

function mergeAndDispose(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0]!
  const merged = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  return merged
}

function boxGeo(
  x: number, y: number, z: number,
  sx: number, sy: number, sz: number,
  rotX = 0, rotY = 0, rotZ = 0,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(sx, sy, sz)
  if (rotX) geo.rotateX(rotX)
  if (rotY) geo.rotateY(rotY)
  if (rotZ) geo.rotateZ(rotZ)
  geo.translate(x, y, z)
  return geo
}

function cylGeo(
  x: number, y: number, z: number,
  rTop: number, rBot: number, height: number,
  axis: 'x' | 'y' | 'z', segs = 16, openEnded = false,
): THREE.BufferGeometry {
  const effective = isHighDetail() && segs > 6 && segs < 20 ? Math.max(16, segs) : segs
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, effective, 1, openEnded)
  if (axis === 'z') geo.rotateX(Math.PI / 2)
  else if (axis === 'x') geo.rotateZ(Math.PI / 2)
  geo.translate(x, y, z)
  return geo
}

function torusGeo(
  x: number, y: number, z: number,
  radius: number, tube: number,
  radialSegs = 10, tubularSegs = 28,
  plane: 'xz' | 'xy' | 'yz' = 'xz',
): THREE.BufferGeometry {
  const rSeg = isHighDetail() ? Math.max(10, radialSegs) : radialSegs
  const tSeg = isHighDetail() ? Math.max(28, tubularSegs) : tubularSegs
  const geo = new THREE.TorusGeometry(radius, tube, rSeg, tSeg)
  if (plane === 'xz') geo.rotateX(Math.PI / 2)
  else if (plane === 'yz') geo.rotateY(Math.PI / 2)
  geo.translate(x, y, z)
  return geo
}

function tubeGeo(
  points: readonly (readonly [number, number, number])[],
  radius: number,
  tubularSegs: number,
  radialSegs = 14,
): THREE.BufferGeometry {
  const rSeg = isHighDetail() ? Math.max(14, radialSegs) : radialSegs
  const curve = new THREE.CatmullRomCurve3(
    points.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
    false,
    'catmullrom',
    0.25,
  )
  return new THREE.TubeGeometry(curve, tubularSegs, radius, rSeg, false)
}

/** Add periodic corrugated armor rib collars along a Catmull-Rom cable conduit. */
function addCorrugatedConduit(
  add: (geo: THREE.BufferGeometry) => void,
  points: readonly (readonly [number, number, number])[],
  radius: number,
  tubularSegs: number,
  ringCount: number,
  radialSegs = 14,
): void {
  const rSeg = isHighDetail() ? Math.max(14, radialSegs) : radialSegs
  const curve = new THREE.CatmullRomCurve3(
    points.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
    false,
    'catmullrom',
    0.25,
  )
  add(new THREE.TubeGeometry(curve, tubularSegs, radius, rSeg, false))
  const up = new THREE.Vector3(0, 1, 0)
  const quat = new THREE.Quaternion()
  for (let i = 1; i <= ringCount; i++) {
    const t = i / (ringCount + 1)
    const pt = curve.getPointAt(t)
    const tan = curve.getTangentAt(t).normalize()
    const ring = new THREE.CylinderGeometry(radius * 1.18, radius * 1.18, radius * 0.62, rSeg)
    quat.setFromUnitVectors(up, tan)
    ring.applyQuaternion(quat)
    ring.translate(pt.x, pt.y, pt.z)
    add(ring)
  }
}

/**
 * Closed, outward-wound thick tapered railway signal sun visor facing local -Y.
 * Deepest at the top crown (+Z), tapering cleanly back down both cheeks (±126°),
 * with open underside for rain drainage and clear close-range visibility.
 */
function taperedVisorGeometry(
  yBack: number,
  zCenter: number,
  rIn: number,
  thickness: number,
  topDepth: number,
  sideDepth: number,
  segments = 14,
): THREE.BufferGeometry {
  const rOut = rIn + thickness
  const maxAngle = (126 * Math.PI) / 180
  const pos: number[] = []
  const idx: number[] = []
  const addQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
  ) => {
    const base = pos.length / 3
    pos.push(...a, ...b, ...c, ...d)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  const ringPoint = (r: number, angle: number, y: number): [number, number, number] => [
    Math.sin(angle) * r,
    y,
    zCenter + Math.cos(angle) * r,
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
    const oB0 = ringPoint(rOut, a0, yBack)
    const oB1 = ringPoint(rOut, a1, yBack)
    const oF0 = ringPoint(rOut, a0, yBack - d0)
    const oF1 = ringPoint(rOut, a1, yBack - d1)
    const iB0 = ringPoint(rIn, a0, yBack)
    const iB1 = ringPoint(rIn, a1, yBack)
    const iF0 = ringPoint(rIn, a0, yBack - d0)
    const iF1 = ringPoint(rIn, a1, yBack - d1)
    addQuad(oB0, oF0, oF1, oB1) // Outer shell
    addQuad(iB1, iF1, iF0, iB0) // Inner shell
    addQuad(oF0, iF0, iF1, oF1) // Front lip
    addQuad(iB0, oB0, oB1, iB1) // Back mounting rim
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

/**
 * Closed annular ring collar in the X-Z plane (front face along -Y) so circular
 * bezels and stepped lens surrounds frame the aspect lenses with zero overlap.
 */
function bezelRingGeometry(
  yBack: number,
  yFront: number,
  zCenter: number,
  rIn: number,
  rOut: number,
  segments = 18,
): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  const addQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
  ) => {
    const base = pos.length / 3
    pos.push(...a, ...b, ...c, ...d)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2
    const a1 = ((i + 1) / segments) * Math.PI * 2
    const c0 = Math.cos(a0), s0 = Math.sin(a0)
    const c1 = Math.cos(a1), s1 = Math.sin(a1)
    const oB0: [number, number, number] = [s0 * rOut, yBack, zCenter + c0 * rOut]
    const oB1: [number, number, number] = [s1 * rOut, yBack, zCenter + c1 * rOut]
    const oF0: [number, number, number] = [s0 * rOut, yFront, zCenter + c0 * rOut]
    const oF1: [number, number, number] = [s1 * rOut, yFront, zCenter + c1 * rOut]
    const iB0: [number, number, number] = [s0 * rIn, yBack, zCenter + c0 * rIn]
    const iB1: [number, number, number] = [s1 * rIn, yBack, zCenter + c1 * rIn]
    const iF0: [number, number, number] = [s0 * rIn, yFront, zCenter + c0 * rIn]
    const iF1: [number, number, number] = [s1 * rIn, yFront, zCenter + c1 * rIn]
    addQuad(oB0, oF0, oF1, oB1)
    addQuad(iB1, iF1, iF0, iB0)
    addQuad(oF0, iF0, iF1, oF1)
    addQuad(iB0, oB0, oB1, iB1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** 7-segment rectangular stencil strokes for embossed railway ID codes on the blue plinth badge. */
function addStencilGlyph(
  add: (geo: THREE.BufferGeometry) => void,
  glyph: 'S' | '9' | '0' | '1',
  cx: number,
  y: number,
  cz: number,
  w: number,
  h: number,
  stroke = 0.0085,
  depth = 0.003,
): void {
  const hw = (w - stroke) / 2
  const hh = (h - stroke) / 2
  const halfH = h / 2
  const segs: Record<string, readonly number[]> = {
    S: [0, 1, 2, 3, 6],
    '9': [0, 1, 2, 3, 4, 6],
    '0': [0, 2, 3, 4, 5, 6],
    '1': [4, 6],
  }
  if (glyph === 'S') {
    // Chamfered corners + stepped mid-stroke distinguish railway 'S' from '5'.
    add(boxGeo(cx + 0.003, y, cz + hh, w - 0.006, depth, stroke))
    add(boxGeo(cx - hw, y, cz + hh * 0.56, stroke, depth, halfH * 0.78))
    add(boxGeo(cx, y, cz, w - 0.006, depth, stroke, 0, -0.14, 0))
    add(boxGeo(cx + hw, y, cz - hh * 0.56, stroke, depth, halfH * 0.78))
    add(boxGeo(cx - 0.003, y, cz - hh, w - 0.006, depth, stroke))
    return
  }
  for (const s of segs[glyph] ?? []) {
    if (s === 0) add(boxGeo(cx, y, cz + hh, w, depth, stroke))
    else if (s === 1) add(boxGeo(cx, y, cz, w, depth, stroke))
    else if (s === 2) add(boxGeo(cx, y, cz - hh, w, depth, stroke))
    else if (s === 3) add(boxGeo(cx - hw, y, cz + hh / 2, stroke, depth, halfH))
    else if (s === 4) add(boxGeo(cx + hw, y, cz + hh / 2, stroke, depth, halfH))
    else if (s === 5) add(boxGeo(cx - hw, y, cz - hh / 2, stroke, depth, halfH))
    else if (s === 6) add(boxGeo(cx + hw, y, cz - hh / 2, stroke, depth, halfH))
  }
}

/** Groups procedural signal hardware by material for minimal draw calls and clean Unity LOD baking. */
class SignalBuilder {
  private readonly buckets = new Map<string, {
    material: THREE.Material
    geometries: THREE.BufferGeometry[]
  }>()

  add(name: string, material: THREE.Material, geo: THREE.BufferGeometry): void {
    let bucket = this.buckets.get(name)
    if (!bucket) {
      bucket = { material, geometries: [] }
      this.buckets.set(name, bucket)
    }
    bucket.geometries.push(geo)
  }

  emit(parent: THREE.Group): void {
    for (const [name, bucket] of this.buckets) {
      if (!bucket.geometries.length) continue
      const mesh = new THREE.Mesh(mergeAndDispose(bucket.geometries), bucket.material)
      mesh.name = name
      parent.add(mesh)
    }
  }
}

/**
 * Modular three-aspect railway dwarf signal on a concrete plinth (矮型三显示信号机, §5.7):
 * stacked cast lamp housings with inter-module gasket gaps, hinged rear access hatches
 * with twin stainless barrel hinges and quick-release clasps, rain-shedding louver vents,
 * bolted lens bezels with thick tapered visors, anchor-bolted base flange, blue signal ID
 * badge, trackside terminal & transponder boxes, and corrugated armored cable conduits.
 */
export class RailSignalModel extends PieceBuilder {
  readonly kind = 'rail-signal'

  build(mod: Extract<Module, { type: 'rail-signal' }>): THREE.Group {
    const g = new THREE.Group()
    const m = this.ctx.mats
    const concrete = this.ctx.finish('floor.concrete')
    const b = new SignalBuilder()

    const high = isHighDetail()
    const low = isLowDetail()

    // -------------------------------------------------------------------------
    // 1. Concrete foundation plinth, pedestal post & blue railway ID badge
    // -------------------------------------------------------------------------
    const base = finishSlab(g, concrete, 0, 0, 0.07, 0.76, 0.76, 0.14)
    base.name = 'signal-concrete-base'
    if (low && base.geometry.index) {
      base.geometry.setIndex(Array.from(base.geometry.index.array.slice(24, 36)))
      base.geometry.clearGroups()
    }

    const post = finishSlab(g, concrete, 0, 0.06, 0.49, 0.36, 0.36, 0.70)
    post.name = 'signal-concrete-post'
    if (low && post.geometry.index) {
      post.geometry.setIndex(Array.from(post.geometry.index.array.slice(0, 24)))
      post.geometry.clearGroups()
    }

    if (low) {
      // Single combined Low-detail housing column covering all 3 heads (12 tris).
      b.add('signal-body-black', m.black, boxGeo(0, 0, 1.75, 0.46, 0.28, 1.66))
      for (let i = 0; i < 3; i++) {
        const z = 1.20 + i * 0.55
        b.add('signal-structure-dark', m.darkSteel, new THREE.CircleGeometry(0.205, 4).rotateX(Math.PI / 2).translate(0, -0.170, z))
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.165, 6), i === 0 ? m.ledRed : m.darkSteel)
        lens.userData.signalAspect = ['red', 'green', 'yellow'][i]
        lens.name = `signal-lamp-${i}`
        lens.rotation.x = Math.PI / 2
        lens.position.set(0, -0.176, z)
        g.add(lens)
        b.add(
          'signal-body-black',
          m.black,
          new THREE.CylinderGeometry(0.215, 0.215, 0.26, 2, 1, true, 0, Math.PI).rotateY(-Math.PI / 2).translate(0, -0.22, z),
        )
      }
      b.emit(g)
      g.scale.setScalar(RAIL_SIGNAL_SCALE)
      return placeLocal(g, mod)
    }

    // Grouting reveal collar at the concrete post-to-plinth joint.
    b.add('signal-structure-dark', m.darkSteel, boxGeo(0, 0.06, 0.146, 0.382, 0.382, 0.012))

    // Iconic blue-and-white enamel railway signal ID plate on front pedestal face (z = 0.69).
    const plateZ = 0.69
    b.add('signal-structure-dark', m.darkSteel, boxGeo(0, -0.129, plateZ, 0.340, 0.006, 0.148))
    b.add('signal-plate-blue', m.blue, boxGeo(0, -0.135, plateZ, 0.334, 0.006, 0.142))
    if (high) {
      for (const sx of [-0.135, 0.135]) {
        for (const sz of [plateZ - 0.050, plateZ + 0.050]) {
          b.add('signal-gaskets-rubber', m.rubber, boxGeo(sx, -0.123, sz, 0.018, 0.008, 0.018))
        }
      }
      // White perimeter trim frame & embossed 3D signal code (S901).
      b.add('signal-conduit-white', m.white, boxGeo(0, -0.1395, plateZ + 0.057, 0.312, 0.003, 0.008))
      b.add('signal-conduit-white', m.white, boxGeo(0, -0.1395, plateZ - 0.057, 0.312, 0.003, 0.008))
      b.add('signal-conduit-white', m.white, boxGeo(-0.152, -0.1395, plateZ, 0.008, 0.003, 0.122))
      b.add('signal-conduit-white', m.white, boxGeo(0.152, -0.1395, plateZ, 0.008, 0.003, 0.122))
      const glyphs: readonly ['S' | '9' | '0' | '1', number][] = [
        ['S', -0.092],
        ['9', -0.032],
        ['0', 0.030],
        ['1', 0.088],
      ]
      for (const [glyph, gx] of glyphs) {
        addStencilGlyph(geo => b.add('signal-conduit-white', m.white, geo), glyph, gx, -0.1398, plateZ, 0.044, 0.072)
      }
      // 4 stainless corner rivets securing the ID badge.
      for (const rx of [-0.136, 0.136]) {
        for (const rz of [plateZ - 0.049, plateZ + 0.049]) {
          b.add('signal-hardware-steel', m.steel, cylGeo(rx, -0.1405, rz, 0.0075, 0.0075, 0.007, 'y', 6))
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2. EPDM isolation pad, heavy bolted steel flange & 4 stainless anchor bolts
    // -------------------------------------------------------------------------
    b.add('signal-gaskets-rubber', m.rubber, boxGeo(0, 0.06, 0.848, 0.344, 0.344, 0.016))
    b.add('signal-structure-dark', m.darkSteel, boxGeo(0, 0.06, 0.870, 0.328, 0.328, 0.028))
    b.add('signal-structure-dark', m.darkSteel, boxGeo(0, 0.025, 0.899, 0.236, 0.236, 0.030))
    b.add('signal-structure-dark', m.darkSteel, cylGeo(0, 0.00, 0.938, 0.094, 0.108, 0.052, 'z', tierSegments(24, 8, 8)))
    if (high) {
      // Cast gusset ribs & collar clamp bolts bracing the signal pedestal neck.
      for (const side of [-1, 1]) {
        b.add('signal-structure-dark', m.darkSteel, boxGeo(side * 0.104, 0.00, 0.922, 0.034, 0.024, 0.046))
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0, side * 0.104, 0.922, 0.024, 0.034, 0.046))
        b.add('signal-hardware-steel', m.steel, cylGeo(side * 0.112, 0.00, 0.938, 0.010, 0.010, 0.024, 'x', 6))
      }
      // 4 heavy stainless corner anchor bolts: flat washer, hex nut & protruding threaded stud.
      for (const bx of [-0.125, 0.125]) {
        for (const by of [-0.065, 0.185]) {
          b.add('signal-hardware-steel', m.steel, cylGeo(bx, by, 0.887, 0.025, 0.025, 0.006, 'z', 8))
          b.add('signal-hardware-steel', m.steel, cylGeo(bx, by, 0.899, 0.019, 0.019, 0.018, 'z', 6))
          b.add('signal-hardware-steel', m.steel, cylGeo(bx, by, 0.918, 0.010, 0.010, 0.042, 'z', 6))
        }
      }
      // Bare metallic earthing strap bolted from the flange down the rear concrete post.
      b.add('signal-hardware-steel', m.steel, boxGeo(-0.085, 0.243, 0.50, 0.020, 0.005, 0.72))
      b.add('signal-hardware-steel', m.steel, boxGeo(-0.085, 0.256, 0.146, 0.032, 0.030, 0.010))
      b.add('signal-hardware-steel', m.steel, cylGeo(-0.085, 0.260, 0.156, 0.009, 0.009, 0.014, 'z', 6))
    }

    // -------------------------------------------------------------------------
    // 3. Three stacked modular lamp housings with gaps, hinges, hatches & vents
    // -------------------------------------------------------------------------
    const bezelSegs = tierSegments(28, 10, 10)
    const lensSegs = tierSegments(28, 12, 6)
    const visorSegs = tierSegments(22, 8, 8)
    for (let i = 0; i < 3; i++) {
      const z = 1.20 + i * 0.55

      // Main matte-black cast aluminum module shell.
      b.add('signal-body-black', m.black, boxGeo(0, -0.025, z, 0.456, 0.214, 0.464))
      if (high) {
        // Stepped top & bottom beveled shell shoulders + front molding flange.
        b.add('signal-body-black', m.black, boxGeo(0, -0.025, z + 0.236, 0.416, 0.188, 0.014))
        b.add('signal-body-black', m.black, boxGeo(0, -0.025, z - 0.236, 0.416, 0.188, 0.014))
        b.add('signal-body-black', m.black, boxGeo(0, -0.136, z, 0.432, 0.010, 0.440))
        // Top rain-drip brow lip overhanging the front gasket edge.
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0, -0.144, z + 0.228, 0.444, 0.018, 0.010))

        // 4 stainless corner assembly screws on the front housing flange.
        for (const sx of [-0.190, 0.190]) {
          for (const sz of [z - 0.190, z + 0.190]) {
            b.add('signal-hardware-steel', m.steel, cylGeo(sx, -0.143, sz, 0.008, 0.008, 0.008, 'y', 6))
          }
        }
      }

      // Deep recessed EPDM perimeter rubber seal separating main shell & rear access hatch.
      b.add('signal-gaskets-rubber', m.rubber, boxGeo(0, 0.090, z, 0.434, 0.016, 0.442))

      // Rear hinged maintenance access hatch door (inspired by photo 1).
      b.add('signal-body-black', m.black, boxGeo(0, 0.125, z, 0.450, 0.054, 0.458))
      if (high) {
        b.add('signal-body-black', m.black, boxGeo(0, 0.156, z, 0.412, 0.012, 0.418))
        // Recessed rear hatch reinforcement border & cast stiffening cross-rib.
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0, 0.163, z + 0.165, 0.340, 0.006, 0.016))
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0, 0.163, z - 0.165, 0.340, 0.006, 0.016))
        b.add('signal-structure-dark', m.darkSteel, boxGeo(-0.162, 0.163, z, 0.016, 0.006, 0.340))
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0.162, 0.163, z, 0.016, 0.006, 0.340))
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0, 0.163, z + 0.025, 0.312, 0.006, 0.018))
        // Stainless manufacturer inspection tag & 4 door-panel corner screws on rear hatch.
        if (i === 0) {
          b.add('signal-hardware-steel', m.steel, boxGeo(0, 0.165, z + 0.095, 0.110, 0.004, 0.048))
        }
        for (const rx of [-0.150, 0.150]) {
          for (const rz of [z - 0.152, z + 0.152]) {
            b.add('signal-hardware-steel', m.steel, boxGeo(rx, 0.165, rz, 0.010, 0.005, 0.010, 0, Math.PI / 4, 0))
          }
        }
        // Compact vertical steel maintenance handle pull near the +x latch side of the rear door.
        b.add('signal-hardware-steel', m.steel, boxGeo(0.132, 0.174, z + 0.072, 0.010, 0.018, 0.010))
        b.add('signal-hardware-steel', m.steel, boxGeo(0.132, 0.174, z - 0.012, 0.010, 0.018, 0.010))
        b.add('signal-hardware-steel', m.steel, boxGeo(0.132, 0.184, z + 0.030, 0.010, 0.008, 0.094))
        // Rear hatch lower louvered breather vent pocket + 3 angled rain-shedding louvers + 2 screws.
        const rvz = z - 0.092
        b.add('signal-gaskets-rubber', m.rubber, boxGeo(0, 0.163, rvz, 0.185, 0.006, 0.088))
        for (let k = 0; k < 3; k++) {
          b.add('signal-structure-dark', m.darkSteel, boxGeo(0, 0.168, rvz - 0.026 + k * 0.026, 0.172, 0.014, 0.008, -0.45, 0, 0))
        }
        for (const sx of [-0.112, 0.112]) {
          b.add('signal-hardware-steel', m.steel, boxGeo(sx, 0.166, rvz, 0.012, 0.006, 0.012, 0, Math.PI / 4, 0))
        }

        // Twin side barrel hinges (-x side) & quick-release clasps (+x side) per module (photo 1).
        for (const dz of [-0.116, 0.116]) {
          const hz = z + dz
          // -X side: twin cast hinge knuckles straddling the gasket seam + stainless barrel pin & bolts.
          b.add('signal-body-black', m.black, boxGeo(-0.244, 0.044, hz, 0.044, 0.064, 0.052))
          b.add('signal-body-black', m.black, boxGeo(-0.244, 0.122, hz, 0.044, 0.058, 0.044))
          b.add('signal-structure-dark', m.darkSteel, boxGeo(-0.262, 0.084, hz, 0.016, 0.104, 0.046))
          b.add('signal-hardware-steel', m.steel, cylGeo(-0.264, 0.088, hz, 0.014, 0.014, 0.082, 'z', 8))
          b.add('signal-hardware-steel', m.steel, boxGeo(-0.268, 0.036, hz, 0.014, 0.016, 0.016, Math.PI / 4, 0, 0))
          b.add('signal-hardware-steel', m.steel, boxGeo(-0.268, 0.126, hz, 0.014, 0.016, 0.016, Math.PI / 4, 0, 0))

          // +X side: latch catch base, strike lug, stainless toggle bail & knurled thumbscrew.
          b.add('signal-structure-dark', m.darkSteel, boxGeo(0.240, 0.050, hz, 0.030, 0.052, 0.052))
          b.add('signal-body-black', m.black, boxGeo(0.240, 0.120, hz, 0.030, 0.046, 0.044))
          b.add('signal-hardware-steel', m.steel, boxGeo(0.256, 0.086, hz, 0.012, 0.090, 0.018))
          b.add('signal-hardware-steel', m.steel, cylGeo(0.263, 0.114, hz, 0.013, 0.013, 0.020, 'x', 6))
          b.add('signal-hardware-steel', m.steel, boxGeo(0.257, 0.046, hz, 0.012, 0.015, 0.015, Math.PI / 4, 0, 0))
        }
        // Padlock security hasp eye centered on the +x rear door latch edge.
        b.add('signal-hardware-steel', m.steel, boxGeo(0.238, 0.090, z, 0.024, 0.034, 0.010))

        // Side heat-dissipation louver vents on both -x and +x faces forward of the door seam.
        for (const side of [-1, 1]) {
          const vx = side * 0.229
          b.add('signal-gaskets-rubber', m.rubber, boxGeo(vx, -0.054, z, 0.008, 0.082, 0.246))
          b.add('signal-structure-dark', m.darkSteel, boxGeo(side * 0.231, -0.054, z + 0.126, 0.012, 0.090, 0.010))
          b.add('signal-structure-dark', m.darkSteel, boxGeo(side * 0.231, -0.054, z - 0.126, 0.012, 0.090, 0.010))
          b.add('signal-structure-dark', m.darkSteel, boxGeo(side * 0.231, -0.097, z, 0.012, 0.008, 0.260))
          b.add('signal-structure-dark', m.darkSteel, boxGeo(side * 0.231, -0.011, z, 0.012, 0.008, 0.260))
          for (let k = 0; k < 5; k++) {
            const lz = z - 0.092 + k * 0.046
            b.add('signal-structure-dark', m.darkSteel, boxGeo(side * 0.235, -0.054, lz, 0.016, 0.074, 0.009, 0, side * 0.42, 0))
          }
        }

        // Bottom condensation drain / breather vent plug under each module.
        b.add('signal-hardware-steel', m.steel, cylGeo(0, -0.068, z - 0.246, 0.012, 0.012, 0.012, 'z', 6))
      }

      // Inter-module recessed shadow gap, bolted collar flanges, rubber neck & 4 coupling bolts.
      if (i < 2) {
        const zGap = z + 0.275
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0, -0.010, zGap - 0.024, 0.300, 0.184, 0.014))
        b.add('signal-structure-dark', m.darkSteel, boxGeo(0, -0.010, zGap + 0.024, 0.300, 0.184, 0.014))
        b.add('signal-gaskets-rubber', m.rubber, cylGeo(0, -0.010, zGap, 0.088, 0.088, 0.036, 'z', tierSegments(10, 6, 6)))
        if (high) {
          b.add('signal-gaskets-rubber', m.rubber, cylGeo(0, -0.010, zGap, 0.098, 0.098, 0.012, 'z', 10))
          for (const cx of [-0.122, 0.122]) {
            for (const cy of [-0.074, 0.054]) {
              b.add('signal-hardware-steel', m.steel, cylGeo(cx, cy, zGap, 0.0085, 0.0085, 0.054, 'z', 6))
            }
          }
        }
      }

      // Front cast circular lens bezel, rubber O-ring gasket, 4 stainless bezel screws.
      b.add('signal-structure-dark', m.darkSteel, bezelRingGeometry(-0.140, -0.162, z, 0.174, 0.214, bezelSegs))
      if (high) {
        b.add('signal-body-black', m.black, bezelRingGeometry(-0.162, -0.175, z, 0.167, 0.196, 18))
        b.add('signal-gaskets-rubber', m.rubber, torusGeo(0, -0.174, z, 0.173, 0.0065, 4, 18, 'xz'))
        // Backing plate seated cleanly behind the aspect lens at y = -0.156 (never occludes lens at -0.176).
        b.add('signal-body-black', m.black, cylGeo(0, -0.149, z, 0.172, 0.172, 0.014, 'y', 16))
        for (const a of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
          b.add('signal-hardware-steel', m.steel, cylGeo(Math.sin(a) * 0.194, -0.167, z + Math.cos(a) * 0.194, 0.009, 0.009, 0.012, 'y', 6))
        }
      }

      // Live aspect lens (kept as its own named node for setRailSignal / StationRailSignalArtwork).
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.165, lensSegs), i === 0 ? m.ledRed : m.darkSteel)
      lens.userData.signalAspect = ['red', 'green', 'yellow'][i]
      lens.name = `signal-lamp-${i}`
      lens.rotation.x = Math.PI / 2
      lens.position.set(0, -0.176, z)
      g.add(lens)

      // Thick outward-wound tapered sun visor (crown reaches y = -0.375, strictly inside -0.380).
      b.add('signal-body-black', m.black, taperedVisorGeometry(-0.155, z, 0.198, 0.015, 0.220, 0.062, visorSegs))
      if (high) {
        // 3 visor-flange mounting tabs & stainless screws locking the visor to the lens collar.
        for (const a of [0, -1.85, 1.85]) {
          const tx = Math.sin(a) * 0.218
          const tz = z + Math.cos(a) * 0.218
          b.add('signal-structure-dark', m.darkSteel, boxGeo(tx, -0.157, tz, 0.024, 0.014, 0.024, 0, a, 0))
          b.add('signal-hardware-steel', m.steel, boxGeo(tx, -0.166, tz, 0.013, 0.010, 0.013, 0, Math.PI / 4, 0))
        }
      }
    }

    // Top weatherproof cap & stainless lifting eye finial on module 2 (finishes at exact z = 2.590 -> 1.000 m).
    b.add('signal-structure-dark', m.darkSteel, cylGeo(0, -0.020, 2.553, 0.068, 0.078, 0.020, 'z', tierSegments(12, 8, 8)))
    b.add('signal-hardware-steel', m.steel, cylGeo(0, -0.020, 2.567, 0.028, 0.032, 0.010, 'z', tierSegments(8, 6, 6)))
    b.add('signal-hardware-steel', m.steel, cylGeo(0, -0.020, 2.581, 0.016, 0.016, 0.018, 'z', 6))

    // -------------------------------------------------------------------------
    // 4. Trackside terminal/relay junction box & yellow-capped transponder box
    // -------------------------------------------------------------------------
    // Main right-side (+x) elevated terminal junction box with flanged bolted lid & side access door.
    const jx = 0.282
    const jy = 0.110
    b.add('signal-structure-dark', m.darkSteel, boxGeo(jx, jy, 0.148, 0.154, 0.230, 0.016))
    for (const ly of [jy - 0.078, jy + 0.078]) {
      b.add('signal-structure-dark', m.darkSteel, boxGeo(jx, ly, 0.198, 0.044, 0.034, 0.084))
    }
    b.add('signal-structure-dark', m.darkSteel, boxGeo(jx, jy, 0.400, 0.158, 0.240, 0.320))
    b.add('signal-hardware-steel', m.steel, boxGeo(jx, jy, 0.585, 0.174, 0.258, 0.026))
    if (high) {
      for (const dx of [-0.058, 0.058]) {
        for (const dy of [-0.092, 0.092]) {
          b.add('signal-hardware-steel', m.steel, boxGeo(jx + dx, jy + dy, 0.160, 0.015, 0.015, 0.010, 0, 0, Math.PI / 4))
        }
      }
      b.add('signal-gaskets-rubber', m.rubber, boxGeo(jx, jy, 0.566, 0.152, 0.234, 0.012))
      b.add('signal-structure-dark', m.darkSteel, boxGeo(jx, jy, 0.605, 0.136, 0.214, 0.014))
      for (const dx of [-0.072, 0.072]) {
        for (const dy of [-0.112, 0.112]) {
          b.add('signal-hardware-steel', m.steel, boxGeo(jx + dx, jy + dy, 0.602, 0.015, 0.015, 0.010, 0, 0, Math.PI / 4))
        }
      }
      // Hinged outer access hatch on +x face (max x = 0.372 < 0.380) with gasket seam, hinges & cam lock.
      b.add('signal-gaskets-rubber', m.rubber, boxGeo(0.362, jy, 0.400, 0.008, 0.204, 0.264))
      b.add('signal-hardware-steel', m.steel, boxGeo(0.368, jy, 0.400, 0.008, 0.192, 0.252))
      for (const hz of [0.33, 0.47]) {
        b.add('signal-structure-dark', m.darkSteel, cylGeo(0.371, jy + 0.094, hz, 0.008, 0.008, 0.026, 'z', 6))
      }
      b.add('signal-structure-dark', m.darkSteel, boxGeo(0.373, jy - 0.072, 0.400, 0.008, 0.024, 0.044))
      b.add('signal-hardware-steel', m.steel, boxGeo(0.376, jy - 0.072, 0.400, 0.006, 0.012, 0.012, Math.PI / 4, 0, 0))
      // Front cooling louver vents on -y face of junction box.
      b.add('signal-gaskets-rubber', m.rubber, boxGeo(jx, jy - 0.121, 0.360, 0.104, 0.006, 0.096))
      for (let k = 0; k < 3; k++) {
        b.add('signal-hardware-steel', m.steel, boxGeo(jx, jy - 0.125, 0.332 + k * 0.028, 0.096, 0.012, 0.007, 0.42, 0, 0))
      }
      // 2 bottom cable glands under the junction box.
      for (const gy of [jy - 0.042, jy + 0.042]) {
        b.add('signal-hardware-steel', m.steel, cylGeo(jx - 0.014, gy, 0.232, 0.019, 0.019, 0.018, 'z', 6))
        b.add('signal-gaskets-rubber', m.rubber, cylGeo(jx - 0.014, gy, 0.214, 0.016, 0.013, 0.020, 'z', 6))
      }
    }

    // Secondary mini yellow-capped trackside transponder box on rear-left plinth (-x, +y, photo 2).
    const tx = -0.275
    const ty = 0.215
    b.add('signal-structure-dark', m.darkSteel, cylGeo(tx, ty, 0.205, 0.024, 0.028, 0.102, 'z', tierSegments(8, 6, 6)))
    b.add('signal-hardware-steel', m.steel, boxGeo(tx, ty, 0.305, 0.112, 0.112, 0.096))
    b.add('signal-accent-yellow', m.psu, boxGeo(tx, ty, 0.384, 0.122, 0.122, 0.042))
    if (high) {
      b.add('signal-structure-dark', m.darkSteel, boxGeo(tx, ty, 0.148, 0.110, 0.110, 0.016))
      b.add('signal-hardware-steel', m.steel, boxGeo(tx - 0.038, ty - 0.038, 0.160, 0.013, 0.013, 0.008, 0, 0, Math.PI / 4))
      b.add('signal-hardware-steel', m.steel, boxGeo(tx + 0.038, ty + 0.038, 0.160, 0.013, 0.013, 0.008, 0, 0, Math.PI / 4))
      b.add('signal-gaskets-rubber', m.rubber, boxGeo(tx, ty, 0.358, 0.106, 0.106, 0.010))
      b.add('signal-accent-yellow', m.psu, boxGeo(tx, ty, 0.411, 0.094, 0.094, 0.014))
      for (const side of [-1, 1]) {
        b.add('signal-hardware-steel', m.steel, boxGeo(tx + side * 0.062, ty, 0.366, 0.008, 0.026, 0.032))
      }
    }

    // -------------------------------------------------------------------------
    // 5. External PVC pipe, corrugated armored conduits, cable glands & wires
    // -------------------------------------------------------------------------
    // White vertical PVC conduit running up the -x concrete post into the flange (photo 1).
    b.add('signal-conduit-white', m.white, tubeGeo([
      [-0.198, -0.055, 0.140],
      [-0.198, -0.055, 0.480],
      [-0.198, -0.055, 0.785],
      [-0.184, -0.048, 0.835],
      [-0.140, -0.030, 0.858],
    ], 0.0155, tierSegments(12, 8, 8), tierSegments(6, 4, 4)))
    if (high) {
      b.add('signal-gaskets-rubber', m.rubber, cylGeo(-0.198, -0.055, 0.149, 0.022, 0.024, 0.018, 'z', 8))
      b.add('signal-gaskets-rubber', m.rubber, cylGeo(-0.146, -0.032, 0.848, 0.021, 0.019, 0.018, 'z', 6))
      for (const cz of [0.34, 0.64]) {
        b.add('signal-hardware-steel', m.steel, boxGeo(-0.196, -0.055, cz, 0.038, 0.042, 0.020))
        b.add('signal-hardware-steel', m.steel, boxGeo(-0.215, -0.038, cz, 0.008, 0.011, 0.011))
        b.add('signal-hardware-steel', m.steel, boxGeo(-0.215, -0.072, cz, 0.008, 0.011, 0.011))
      }
    }

    // Heavy corrugated black armored conduit loop #1 sweeping from plinth rear into terminal box.
    const conduitLoop1: readonly (readonly [number, number, number])[] = [
      [0.050, 0.310, 0.145],
      [0.140, 0.342, 0.178],
      [0.275, 0.335, 0.184],
      [0.305, 0.245, 0.186],
      [jx - 0.014, jy + 0.042, 0.214],
    ]
    const conduitLoop2: readonly (readonly [number, number, number])[] = [
      [jx - 0.014, jy - 0.042, 0.214],
      [0.215, 0.268, 0.176],
      [0.020, 0.292, 0.174],
      [-0.175, 0.285, 0.178],
      [tx, ty, 0.258],
    ]
    if (high) {
      addCorrugatedConduit(geo => b.add('signal-gaskets-rubber', m.rubber, geo), conduitLoop1, 0.020, 14, 7, 6)
      b.add('signal-hardware-steel', m.steel, cylGeo(0.050, 0.310, 0.149, 0.028, 0.030, 0.018, 'z', 6))
      addCorrugatedConduit(geo => b.add('signal-gaskets-rubber', m.rubber, geo), conduitLoop2, 0.016, 14, 6, 6)
    } else {
      b.add('signal-gaskets-rubber', m.rubber, tubeGeo(conduitLoop1, 0.020, 8, 4))
      b.add('signal-gaskets-rubber', m.rubber, tubeGeo(conduitLoop2, 0.016, 8, 4))
    }

    // Armored feeder conduit from terminal box into base neck/bottom module (keeps rear doors clear!).
    b.add('signal-gaskets-rubber', m.rubber, tubeGeo([
      [0.200, 0.155, 0.510],
      [0.194, 0.172, 0.640],
      [0.196, 0.155, 0.840],
      [0.182, 0.090, 0.945],
      [0.156, 0.045, 0.968],
    ], 0.014, tierSegments(14, 8, 8), tierSegments(6, 4, 4)))
    if (high) {
      b.add('signal-hardware-steel', m.steel, cylGeo(0.198, 0.155, 0.510, 0.018, 0.018, 0.022, 'x', 6))
      // Stainless P-clip clamp & bottom-module entry gland.
      b.add('signal-hardware-steel', m.steel, cylGeo(0.195, 0.168, 0.72, 0.019, 0.019, 0.020, 'z', 6))
      b.add('signal-hardware-steel', m.steel, boxGeo(0.184, 0.168, 0.72, 0.026, 0.022, 0.014))
      b.add('signal-hardware-steel', m.steel, cylGeo(0.156, 0.045, 0.960, 0.017, 0.017, 0.022, 'z', 6))

      // Inter-module flexible armored jumper conduits bridging the +x side/rear edge across each gap.
      for (let i = 0; i < 2; i++) {
        const zBot = 1.38 + i * 0.55
        const zTop = 1.57 + i * 0.55
        const zMid = (zBot + zTop) * 0.5
        b.add('signal-hardware-steel', m.steel, cylGeo(0.228, 0.030, zBot, 0.013, 0.013, 0.018, 'x', 6))
        b.add('signal-hardware-steel', m.steel, cylGeo(0.228, 0.030, zTop, 0.013, 0.013, 0.018, 'x', 6))
        b.add('signal-gaskets-rubber', m.rubber, tubeGeo([
          [0.232, 0.030, zBot],
          [0.256, 0.030, zBot + 0.028],
          [0.262, 0.030, zMid],
          [0.256, 0.030, zTop - 0.028],
          [0.232, 0.030, zTop],
        ], 0.0095, 10, 6))
      }

      // Color-coded insulated signal hookup wires routed cleanly outside the rear concrete post (y >= 0.256).
      b.add('signal-gaskets-rubber', m.rubber, cylGeo(0.218, 0.230, 0.440, 0.018, 0.016, 0.018, 'y', 8))
      b.add('signal-hardware-steel', m.steel, boxGeo(0.088, 0.254, 0.640, 0.068, 0.026, 0.018))
      b.add('signal-hardware-steel', m.steel, boxGeo(0.060, 0.246, 0.640, 0.012, 0.016, 0.012))
      b.add('signal-hardware-steel', m.steel, boxGeo(0.116, 0.246, 0.640, 0.012, 0.016, 0.012))
      b.add('signal-gaskets-rubber', m.rubber, cylGeo(0.088, 0.210, 0.875, 0.022, 0.020, 0.018, 'y', 8))
      b.add('signal-wire-orange', m.orange, tubeGeo([
        [0.218, 0.232, 0.448],
        [0.160, 0.264, 0.495],
        [0.102, 0.262, 0.640],
        [0.102, 0.260, 0.835],
        [0.096, 0.246, 0.872],
        [0.096, 0.205, 0.876],
      ], 0.0062, 12, 5))
      b.add('signal-plate-blue', m.blue, tubeGeo([
        [0.214, 0.232, 0.436],
        [0.148, 0.262, 0.478],
        [0.088, 0.262, 0.640],
        [0.088, 0.260, 0.835],
        [0.088, 0.246, 0.872],
        [0.088, 0.205, 0.876],
      ], 0.0058, 12, 5))
      b.add('signal-conduit-white', m.white, tubeGeo([
        [0.210, 0.232, 0.424],
        [0.136, 0.260, 0.460],
        [0.074, 0.262, 0.640],
        [0.074, 0.260, 0.835],
        [0.080, 0.246, 0.872],
        [0.080, 0.205, 0.876],
      ], 0.0054, 12, 5))
    }

    b.emit(g)
    g.scale.setScalar(RAIL_SIGNAL_SCALE)
    return placeLocal(g, mod)
  }
}

/** Only the aspect lenses stay outside static equipment batches. */
export function setRailSignal(group: THREE.Object3D, green: boolean, mats: { ledRed: THREE.Material; ledGreen: THREE.Material; darkSteel: THREE.Material }): void {
  for (const i of [0, 1]) {
    const lens = group.getObjectByName(`signal-lamp-${i}`) as THREE.Mesh | undefined
    if (lens) lens.material = i === 0 ? (green ? mats.darkSteel : mats.ledRed) : (green ? mats.ledGreen : mats.darkSteel)
  }
}
