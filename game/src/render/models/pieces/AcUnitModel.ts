import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Module } from '../../../sim/types.ts'
import { isCompactAcUnit } from '../../../sim/acUnits.ts'
import { PieceBuilder } from '../PieceBuilder.ts'
import { buildCompactAcUnit } from './AcUnitCompactModel.ts'
import { isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'
import {
  AC_DECAL_CELLS,
  acUnitMaterials,
  decalQuadGeometry,
  outwardFaceGeometry,
  weldedPlateGeometry,
  type AcDecalCell,
} from './AcUnitArt.ts'

const NOM_W2 = 1.40
const NOM_W1 = 0.70
const NOM_H = 0.70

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
  axis: 'x' | 'y' | 'z', segs = 20, openEnded = false,
): THREE.BufferGeometry {
  const effective = isHighDetail() && segs > 6 && segs < 20 ? 20 : segs
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, effective, 1, openEnded)
  if (axis === 'z') geo.rotateX(Math.PI / 2)
  else if (axis === 'x') geo.rotateZ(Math.PI / 2)
  geo.translate(x, y, z)
  return geo
}

function tubeGeo(
  points: readonly (readonly [number, number, number])[],
  radius: number,
  tubularSegs: number,
  radialSegs = 16,
): THREE.BufferGeometry {
  const rSeg = isHighDetail() ? Math.max(16, radialSegs) : radialSegs
  const curve = new THREE.CatmullRomCurve3(
    points.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
    false,
    'catmullrom',
    0.22,
  )
  return new THREE.TubeGeometry(curve, tubularSegs, radius, rSeg, false)
}

/**
 * Shallow arched dome height for the twin top fan safety guards:
 * rises smoothly from the cowl rim (z = 2.615) to the center medallion (z = 2.695).
 */
function fanDomeZ(r: number): number {
  const t = Math.min(1, r / 0.515)
  return 2.615 + 0.080 * Math.cos(t * Math.PI * 0.5)
}

/**
 * Flared industrial Venturi bellmouth shroud (LatheGeometry around Z).
 * Outer shell and rolled upper lip curl cleanly into the fan throat.
 */
function fanBellmouthGeometry(cx: number, cy: number, radialSegs: number): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.478, 2.412),
    new THREE.Vector2(0.546, 2.412),
    new THREE.Vector2(0.542, 2.445),
    new THREE.Vector2(0.520, 2.525),
    new THREE.Vector2(0.514, 2.585),
    new THREE.Vector2(0.530, 2.605),
    new THREE.Vector2(0.524, 2.620),
    new THREE.Vector2(0.490, 2.620),
    new THREE.Vector2(0.478, 2.600),
  ]
  const geo = new THREE.LatheGeometry(profile, radialSegs)
  geo.rotateX(Math.PI / 2)
  geo.translate(cx, cy, 0)
  return geo
}

/** Inward-facing dark cylindrical fan throat wall visible down inside the shroud. */
function fanInnerThroatGeometry(cx: number, cy: number, radialSegs: number): THREE.BufferGeometry {
  // Decreasing Y on LatheGeometry faces inward toward the center axis.
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.478, 2.600),
    new THREE.Vector2(0.474, 2.540),
    new THREE.Vector2(0.476, 2.418),
  ]
  const geo = new THREE.LatheGeometry(profile, radialSegs)
  geo.rotateX(Math.PI / 2)
  geo.translate(cx, cy, 0)
  return geo
}

/** One swept, pitched axial fan blade around `(cx, cy, z0)`. */
function fanBladeGeometry(cx: number, cy: number, z0: number, angle: number, high: boolean): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(0.325, 0.145, 0.012, high ? 4 : 2, high ? 2 : 1, 1)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i)
    const ly = pos.getY(i)
    const lz = pos.getZ(i)
    const u = (lx + 0.1625) / 0.325 // 0 at hub root -> 1 at blade tip
    // Taper narrow at root, broad airfoil paddle toward tip, slight backward sweep.
    const chordScale = 0.56 + 0.58 * Math.sin(Math.min(1, u * 0.92 + 0.12) * Math.PI * 0.65)
    const sy = ly * chordScale
    const sweepY = -0.042 * u * u
    // Pitch twist: steeper near hub (30 deg), flatter near tip (18 deg).
    const pitch = (30 - 12 * u) * (Math.PI / 180)
    const ry = sy * Math.cos(pitch) - lz * Math.sin(pitch) + sweepY
    const rz = sy * Math.sin(pitch) + lz * Math.cos(pitch)
    const rx = lx + 0.290 // spans r = 0.1275 .. 0.4525
    pos.setXYZ(i, rx, ry, rz)
  }
  geo.computeVertexNormals()
  geo.rotateZ(angle)
  geo.translate(cx, cy, z0)
  return geo
}

/**
 * Collects procedural sub-parts into material-grouped meshes so each AC unit
 * submits few draw calls, batches cleanly across modules, and builds only the
 * active independent LOD tier directly.
 */
class AcBuilder {
  private readonly buckets = new Map<string, {
    material: THREE.Material
    parts: THREE.BufferGeometry[]
  }>()

  add(name: string, material: THREE.Material, geo: THREE.BufferGeometry): void {
    let bucket = this.buckets.get(name)
    if (!bucket) {
      bucket = { material, parts: [] }
      this.buckets.set(name, bucket)
    }
    bucket.parts.push(geo)
  }

  emit(parent: THREE.Group): void {
    for (const [name, bucket] of this.buckets) {
      if (!bucket.parts.length) continue
      const mesh = new THREE.Mesh(mergeAndDispose(bucket.parts), bucket.material)
      mesh.name = name
      parent.add(mesh)
    }
  }
}

/**
 * Floor-standing commercial VRF / rooftop HVAC condenser unit (空调风机, 3 × 2 × 2.7 m):
 * galvanized I-beam skid frame, modular welded steel cladding plates with dark seams,
 * multi-layer condenser coil fin bays & louvers, twin Venturi axial exhaust fans with
 * domed wire guards, insulated & copper refrigerant plumbing with brass manifold gauges,
 * and weatherproof electrical isolator with color-coded conduits and wires (§9.5).
 */
export class AcUnitModel extends PieceBuilder {
  readonly kind = 'ac-unit'

  build(mod: Extract<Module, { type: 'ac-unit' }>): THREE.Group {
    if (isCompactAcUnit(mod.cfg)) {
      return this.placeLocal(buildCompactAcUnit(mod, this.ctx.mats), mod)
    }
    const g = new THREE.Group()
    const m = this.ctx.mats
    const kit = acUnitMaterials(m)
    const b = new AcBuilder()
    const high = isHighDetail()
    const low = isLowDetail()

    const addTube = (
      name: string,
      material: THREE.Material,
      points: readonly (readonly [number, number, number])[],
      radius: number,
      tubularSegs: number,
      radialSegs = 10,
    ): void => {
      const tSegs = high ? tubularSegs : Math.max(6, Math.round(tubularSegs * 0.5))
      const rSegs = high ? radialSegs : Math.max(4, Math.round(radialSegs * 0.5))
      b.add(name, material, tubeGeo(points, radius, tSegs, rSegs))
    }

    const addPlate = (
      x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
      axis: 'x' | 'y' | 'z', sign: -1 | 1, flipU = false, keepInLow = true,
    ): void => {
      if (low && !keepInLow) return
      const sx = x1 - x0
      const sy = y1 - y0
      const sz = z1 - z0
      if (sx <= 0.004 || sy <= 0.004 || sz <= 0.004) return
      const mx = (x0 + x1) * 0.5
      const my = (y0 + y1) * 0.5
      const mz = (z0 + z1) * 0.5
      const horizSpan = axis === 'x' ? sy : sx
      const wide = horizSpan > 0.92
      const nomW = wide ? NOM_W2 : NOM_W1
      const bucketName = wide ? 'ac-plates-2x1' : 'ac-plates-1x1'
      const mat = wide ? kit.panel2x1 : kit.panel1x1
      const geo = low
        ? outwardFaceGeometry(mx, my, mz, sx, sy, sz, axis, sign, nomW, NOM_H, flipU)
        : weldedPlateGeometry(mx, my, mz, sx, sy, sz, nomW, NOM_H, flipU)
      b.add(bucketName, mat, geo)
    }

    // -------------------------------------------------------------------------
    // 1. Galvanized steel I-beam skid base, rubber isolator pads & support legs
    // -------------------------------------------------------------------------
    const legXs = [-0.34, 0.55, 1.45, 2.34]
    const railYs = [-0.34, 1.34]

    if (!low) {
      // Anti-vibration rubber floor pads (min.z = 0.000 exact).
      for (const x of legXs) {
        for (const y of railYs) {
          b.add('ac-base-rubber', m.black, boxGeo(x, y, 0.014, 0.16, 0.16, 0.028))
        }
      }
    }

    // Twin longitudinal galvanized I-beam skid rails (x = -0.45 .. 2.45, width = 2.90 m).
    for (const y of railYs) {
      if (high) {
        b.add('ac-skid-frame', kit.galvanized, boxGeo(1.0, y, 0.038, 2.90, 0.14, 0.020))
        b.add('ac-skid-frame', kit.galvanized, boxGeo(1.0, y, 0.1015, 2.90, 0.034, 0.107))
        b.add('ac-skid-frame', kit.galvanized, boxGeo(1.0, y, 0.165, 2.90, 0.14, 0.020))
        for (const ex of [-0.438, 2.438]) {
          b.add('ac-skid-frame', kit.galvanized, boxGeo(ex, y, 0.1015, 0.014, 0.136, 0.107))
        }
      } else {
        b.add('ac-skid-frame', kit.galvanized, boxGeo(1.0, y, 0.095, 2.90, 0.14, 0.16))
      }
    }

    if (!low) {
      // Transverse steel cross-channels & end side channels forming the open rooftop frame.
      for (const x of legXs) {
        if (high) {
          b.add('ac-skid-frame', kit.galvanized, boxGeo(x, 0.5, 0.064, 0.088, 1.54, 0.016))
          b.add('ac-skid-frame', kit.galvanized, boxGeo(x, 0.5, 0.110, 0.026, 1.54, 0.076))
          b.add('ac-skid-frame', kit.galvanized, boxGeo(x, 0.5, 0.156, 0.088, 1.54, 0.016))
        } else {
          b.add('ac-skid-frame', kit.galvanized, boxGeo(x, 0.5, 0.110, 0.088, 1.54, 0.108))
        }
      }
      if (high) {
        for (const ex of [-0.422, 2.422]) {
          b.add('ac-skid-frame', kit.galvanized, boxGeo(ex, 0.5, 0.062, 0.056, 1.54, 0.016))
          b.add('ac-skid-frame', kit.galvanized, boxGeo(ex, 0.5, 0.106, 0.018, 1.54, 0.072))
          b.add('ac-skid-frame', kit.galvanized, boxGeo(ex, 0.5, 0.150, 0.056, 1.54, 0.016))
        }
      }

      // Raised cabinet mounting plinth pedestals + bolted flange plates + chrome anchor bolts.
      const pedSegs = tierSegments(20, 6, 4)
      for (const x of legXs) {
        for (const y of railYs) {
          b.add('ac-skid-frame', kit.galvanized, cylGeo(x, y, 0.2075, 0.044, 0.048, 0.065, 'z', pedSegs))
          if (high) {
            b.add('ac-skid-frame', kit.galvanized, boxGeo(x, y, 0.181, 0.125, 0.125, 0.012))
            b.add('ac-skid-frame', kit.galvanized, boxGeo(x, y, 0.234, 0.125, 0.125, 0.012))
            for (const dx of [-0.044, 0.044]) {
              for (const dy of [-0.044, 0.044]) {
                b.add('ac-hardware', kit.chrome, cylGeo(x + dx, y + dy, 0.191, 0.008, 0.008, 0.010, 'z', 6))
              }
            }
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2. Dark recessed structural core & modular welded steel cladding plates
    // -------------------------------------------------------------------------
    // Core recessed 12 mm behind the outer cladding skin so every 10 mm plate seam
    // reveals a true dark recessed shadow joint with zero Z-fighting.
    b.add('ac-core', m.darkSteel, boxGeo(1.0, 0.5, 1.309, 2.776, 1.776, 2.128))
    if (!low) {
      // Lower drip pan closing the underside cleanly from low viewing angles.
      b.add('ac-core', m.darkSteel, boxGeo(1.0, 0.5, 0.244, 2.80, 1.80, 0.024))
    }

    // Front (-y, y = -0.400) & Back (+y, y = +1.400) welded plate cladding.
    for (const side of [-1, 1] as const) {
      const yInner = side < 0 ? -0.400 : 1.388
      const yOuter = side < 0 ? -0.388 : 1.400
      const flipSide = side > 0

      // Lower service bay row (z = 0.252 .. 0.905): corner piers + 3 modular doors.
      addPlate(-0.396, -0.275, yInner, yOuter, 0.252, 0.905, 'y', side, flipSide)
      addPlate(-0.265, 0.545, yInner, yOuter, 0.252, 0.905, 'y', side, !flipSide)
      addPlate(0.555, 1.445, yInner, yOuter, 0.252, 0.905, 'y', side, flipSide)
      addPlate(1.455, 2.265, yInner, yOuter, 0.252, 0.905, 'y', side, !flipSide)
      addPlate(2.275, 2.396, yInner, yOuter, 0.252, 0.905, 'y', side, flipSide)

      // Mid horizontal welded structural belt rail (z = 0.915 .. 0.975).
      addPlate(-0.396, 0.995, yInner, yOuter, 0.915, 0.975, 'y', side, flipSide)
      addPlate(1.005, 2.396, yInner, yOuter, 0.915, 0.975, 'y', side, !flipSide)

      // Upper corner welded columns (2 stacked courses) & intermediate coil mullions.
      for (const [x0, x1, flip] of [
        [-0.396, -0.275, flipSide],
        [2.275, 2.396, !flipSide],
      ] as const) {
        addPlate(x0, x1, yInner, yOuter, 0.985, 1.615, 'y', side, flip)
        addPlate(x0, x1, yInner, yOuter, 1.625, 2.255, 'y', side, !flip)
      }
      // Intermediate vertical mullions & mid transom framing the 3×2 condenser windows (Image 1).
      const yMull0 = side < 0 ? -0.408 : 1.388
      const yMull1 = side < 0 ? -0.388 : 1.408
      addPlate(0.515, 0.575, yMull0, yMull1, 0.985, 2.255, 'y', side, flipSide, false)
      addPlate(1.425, 1.485, yMull0, yMull1, 0.985, 2.255, 'y', side, !flipSide, false)
      addPlate(-0.275, 2.275, yMull0, yMull1, 1.600, 1.640, 'y', side, flipSide, false)

      // Top header fascia band (z = 2.265 .. 2.375).
      addPlate(-0.396, 0.995, yInner, yOuter, 2.265, 2.375, 'y', side, !flipSide)
      addPlate(1.005, 2.396, yInner, yOuter, 2.265, 2.375, 'y', side, flipSide)

      // Corner structural fasteners along welded seams.
      if (high) {
        const yBolt = side < 0 ? -0.402 : 1.402
        for (const bx of [-0.335, 0.545, 1.455, 2.335]) {
          for (const bz of [0.30, 0.86, 1.03, 1.62, 2.21, 2.32]) {
            b.add('ac-hardware', kit.chrome, boxGeo(bx, yBolt, bz, 0.011, 0.006, 0.011, 0, Math.PI / 4, 0))
          }
        }
      }
    }

    if (!low) {
      // Sleek industrial blue top fascia accent bar on front (-y) & subtle strip on back (+y).
      b.add('ac-accent-blue', kit.accentBlue, boxGeo(1.0, -0.403, 2.320, 2.52, 0.008, 0.024))
      b.add('ac-accent-blue', kit.accentBlue, boxGeo(1.0, 1.403, 2.320, 2.52, 0.008, 0.018))
    }

    // Left (-x, x = -0.400) & Right (+x, x = +2.400) end wall welded plates & side louver bays.
    for (const side of [-1, 1] as const) {
      const xInner = side < 0 ? -0.400 : 2.388
      const xOuter = side < 0 ? -0.388 : 2.400
      const flipSide = side > 0

      // Lower side welded cladding: 2 unstretched 1×1 plates with crisp vertical weld seam.
      addPlate(xInner, xOuter, -0.388, 0.495, 0.252, 0.905, 'x', side, flipSide)
      addPlate(xInner, xOuter, 0.505, 1.388, 0.252, 0.905, 'x', side, !flipSide)

      // Mid side structural belt (z = 0.915 .. 0.975).
      addPlate(xInner, xOuter, -0.388, 0.495, 0.915, 0.975, 'x', side, !flipSide)
      addPlate(xInner, xOuter, 0.505, 1.388, 0.915, 0.975, 'x', side, flipSide)

      // Upper corner cladding piers flanking the recessed side louver bay (Image 2).
      for (const [y0, y1, flip] of [
        [-0.388, -0.155, flipSide],
        [1.155, 1.388, !flipSide],
      ] as const) {
        addPlate(xInner, xOuter, y0, y1, 0.985, 1.615, 'x', side, flip)
        addPlate(xInner, xOuter, y0, y1, 1.625, 2.255, 'x', side, !flip)
      }

      if (!low) {
        // Wraparound corner vertical intake vent slots on upper piers (echoing Image 2).
        const xSlot = side < 0 ? -0.4015 : 2.4015
        for (const sy of [-0.272, 1.272]) {
          b.add('ac-base-rubber', m.black, boxGeo(xSlot, sy, 1.62, 0.008, 0.115, 1.12))
          if (high) {
            for (let k = 0; k < 18; k++) {
              const lz = 1.10 + k * 0.061
              b.add('ac-louver-light', kit.louverLight, boxGeo(side < 0 ? -0.405 : 2.405, sy, lz, 0.012, 0.108, 0.012, 0, side * 0.42, 0))
            }
          }
        }
      }

      // Top side header fascia band (z = 2.265 .. 2.375).
      addPlate(xInner, xOuter, -0.388, 0.495, 2.265, 2.375, 'x', side, flipSide)
      addPlate(xInner, xOuter, 0.505, 1.388, 2.265, 2.375, 'x', side, !flipSide)

      // Recessed side condenser coil bank + pale stamped horizontal louver grille (Image 2).
      const xCoil = side < 0 ? -0.391 : 2.391
      for (const [ya, yb] of [[-0.145, 0.490], [0.510, 1.145]] as const) {
        const ym = (ya + yb) * 0.5
        const spanY = yb - ya
        b.add(
          'ac-coil-fins',
          kit.coilFins,
          outwardFaceGeometry(xCoil, ym, 1.62, 0.008, spanY, 1.25, 'x', side, 1.25, 1.25),
        )
      }
      if (!low) {
        // Raised stamped side louver perimeter frame + center vertical stiffener rib.
        const xFrame = side < 0 ? -0.403 : 2.403
        b.add('ac-louver-light', kit.louverLight, boxGeo(xFrame, -0.135, 1.62, 0.022, 0.036, 1.26))
        b.add('ac-louver-light', kit.louverLight, boxGeo(xFrame, 1.135, 1.62, 0.022, 0.036, 1.26))
        b.add('ac-louver-light', kit.louverLight, boxGeo(xFrame, 0.500, 1.62, 0.022, 0.032, 1.24))
        b.add('ac-louver-light', kit.louverLight, boxGeo(xFrame, 0.500, 2.238, 0.022, 1.30, 0.030))
        b.add('ac-louver-light', kit.louverLight, boxGeo(xFrame, 0.500, 1.002, 0.022, 1.30, 0.030))
        // Angled stamped pale-steel side louvers across both sub-bays.
        for (const [ya, yb] of [[-0.112, 0.480], [0.520, 1.112]] as const) {
          const yMid = (ya + yb) * 0.5
          const spanY = yb - ya
          for (let i = 0; i < 20; i++) {
            if (!high && i % 2 === 1) continue
            const lz = 1.038 + i * 0.061
            b.add('ac-louver-light', kit.louverLight, boxGeo(xFrame + side * 0.004, yMid, lz, 0.028, spanY, 0.010, 0, side * 0.48, 0))
          }
        }
      }
    }

    // Top roof deck: 3 × 2 modular welded steel plates with 10 mm dark seams + corner crane lifting lugs.
    const roofXs: Array<[number, number]> = [[-0.394, 0.530], [0.540, 1.460], [1.470, 2.394]]
    const roofYs: Array<[number, number]> = [[-0.394, 0.495], [0.505, 1.394]]
    for (let xi = 0; xi < roofXs.length; xi++) {
      for (let yi = 0; yi < roofYs.length; yi++) {
        const [x0, x1] = roofXs[xi]!
        const [y0, y1] = roofYs[yi]!
        addPlate(x0, x1, y0, y1, 2.373, 2.385, 'z', 1, ((xi + yi) & 1) === 1)
      }
    }
    if (!low) {
      // 4 galvanized roof corner crane lifting lugs with safety-yellow shackle pin collar.
      for (const lx of [-0.34, 2.34]) {
        for (const ly of [-0.34, 1.34]) {
          b.add('ac-skid-frame', kit.galvanized, boxGeo(lx, ly, 2.391, 0.08, 0.08, 0.012))
          b.add('ac-skid-frame', kit.galvanized, boxGeo(lx, ly, 2.426, 0.016, 0.058, 0.062))
          if (high) b.add('ac-safety-yellow', m.psu, cylGeo(lx, ly, 2.435, 0.014, 0.014, 0.022, 'x', 8))
        }
      }
    }

    // -------------------------------------------------------------------------
    // 3. Multi-layer front & back condenser coil fin banks + 3D slats + wire mesh
    // -------------------------------------------------------------------------
    const frontBays: Array<[number, number]> = [
      [-0.268, 0.508],
      [0.582, 1.418],
      [1.492, 2.268],
    ]
    for (const side of [-1, 1] as const) {
      const yCoil = side < 0 ? -0.391 : 1.391
      const ySlat = side < 0 ? -0.398 : 1.398
      const yWire = side < 0 ? -0.408 : 1.408

      for (const [xa, xb] of frontBays) {
        const xm = (xa + xb) * 0.5
        const w = xb - xa
        // Layer 1: High-resolution metallic hydrophilic condenser coil fin backing (1:1 physical UV per bay).
        b.add(
          'ac-coil-fins',
          kit.coilFins,
          outwardFaceGeometry(xm, yCoil, 1.62, w, 0.008, 1.26, 'y', side, 1.26, 1.26),
        )
        if (low) continue
        // Layer 2: 3D tilted dark-anodized condenser fins per bay.
        for (let i = 0; i < 20; i++) {
          if (!high && i % 2 === 1) continue
          const lz = 1.015 + i * 0.0635
          if (Math.abs(lz - 1.62) < 0.028) continue // clear horizontal transom mullion
          b.add('ac-louver-dark', kit.louverDark, boxGeo(xm, ySlat, lz, w - 0.012, 0.026, 0.009, side * 0.46, 0, 0))
        }
        // Layer 3: Protective metallic wire mesh guard rods (vertical & horizontal tie wires).
        if (high) {
          for (let col = 1; col <= 4; col++) {
            const wx = xa + (w * col) / 5
            b.add('ac-fan-guard', kit.galvanized, cylGeo(wx, yWire, 1.62, 0.0038, 0.0038, 1.24, 'z', 4, true))
          }
          for (const wz of [1.14, 1.32, 1.48, 1.76, 1.94, 2.12]) {
            b.add('ac-fan-guard', kit.galvanized, cylGeo(xm, yWire + side * 0.002, wz, 0.0035, 0.0035, w - 0.01, 'x', 4, true))
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. Twin top Venturi axial exhaust fan assemblies (z = 2.385 .. 2.700 exact)
    // -------------------------------------------------------------------------
    for (const fx of [0.30, 1.70]) {
      const fy = 0.50
      if (low) {
        b.add('ac-fan-housing', kit.panel1x1, cylGeo(fx, fy, 2.515, 0.518, 0.542, 0.21, 'z', 8))
        const lowDisk = new THREE.CircleGeometry(0.475, 8)
        lowDisk.translate(fx, fy, 2.616)
        b.add('ac-fan-plenum', m.black, lowDisk)
        continue
      }

      // Galvanized circular base mounting flange & 8 chrome anchor bolts.
      b.add('ac-skid-frame', kit.galvanized, cylGeo(fx, fy, 2.398, 0.562, 0.572, 0.026, 'z', high ? 24 : 12))
      if (high) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8
          b.add('ac-hardware', kit.chrome, cylGeo(fx + Math.cos(a) * 0.548, fy + Math.sin(a) * 0.548, 2.415, 0.008, 0.008, 0.010, 'z', 6))
        }
      }

      // Flared Venturi bellmouth outer shroud.
      b.add('ac-fan-housing', kit.panel1x1, fanBellmouthGeometry(fx, fy, high ? 36 : 14))

      // Rolled stainless upper lip rim catching sky reflection around Venturi mouth.
      if (high) {
        const rim = new THREE.TorusGeometry(0.512, 0.011, 12, 36)
        rim.translate(fx, fy, 2.616)
        b.add('ac-hardware', kit.chrome, rim)
      }

      // Dark recessed plenum barrel (inward-facing) & floor disk (deep visual cavity behind blades).
      const plenumSegs = high ? 32 : 12
      const highDisk = new THREE.CircleGeometry(0.476, plenumSegs)
      highDisk.translate(fx, fy, 2.418)
      b.add('ac-fan-plenum', m.black, highDisk)
      b.add('ac-fan-plenum', m.black, fanInnerThroatGeometry(fx, fy, plenumSegs))

      // Motor hub, chrome spinner cap & 4 radial motor spider arms.
      b.add('ac-core', m.darkSteel, cylGeo(fx, fy, 2.495, 0.132, 0.140, 0.115, 'z', high ? 28 : 10))
      b.add('ac-hardware', kit.chrome, cylGeo(fx, fy, 2.562, 0.072, 0.118, 0.024, 'z', high ? 24 : 8))
      for (let i = 0; i < 4; i++) {
        const a = i * (Math.PI / 2) + Math.PI / 4
        b.add('ac-skid-frame', kit.galvanized, boxGeo(
          fx + Math.cos(a) * 0.30, fy + Math.sin(a) * 0.30, 2.462,
          0.35, 0.020, 0.018, 0, 0, a,
        ))
      }

      // 5 swept, pitched airfoil axial fan blades (catches directional light through guard).
      for (let i = 0; i < 5; i++) {
        b.add('ac-fan-blades', kit.fanBlade, fanBladeGeometry(fx, fy, 2.518, (i * Math.PI * 2) / 5 + 0.35, high))
      }

      // Domed concentric safety wire fan guard (max.z = 2.700 exact).
      const guardRadii = high ? [0.10, 0.18, 0.26, 0.34, 0.42, 0.495] : [0.18, 0.34, 0.495]
      for (const r of guardRadii) {
        const ring = new THREE.TorusGeometry(r, 0.0048, high ? 8 : 4, high ? 32 : 12)
        ring.translate(fx, fy, fanDomeZ(r))
        b.add('ac-fan-guard', kit.galvanized, ring)
      }
      // Arched radial dome ribs spanning rim to center hub.
      const ribCount = high ? 8 : 4
      for (let i = 0; i < ribCount; i++) {
        const a = (i / ribCount) * Math.PI * 2
        const ca = Math.cos(a)
        const sa = Math.sin(a)
        const pts: Array<[number, number, number]> = [
          [fx + ca * 0.065, fy + sa * 0.065, fanDomeZ(0.065)],
          [fx + ca * 0.20, fy + sa * 0.20, fanDomeZ(0.20)],
          [fx + ca * 0.36, fy + sa * 0.36, fanDomeZ(0.36)],
          [fx + ca * 0.495, fy + sa * 0.495, fanDomeZ(0.495)],
          [fx + ca * 0.520, fy + sa * 0.520, 2.605],
        ]
        b.add('ac-fan-guard', kit.galvanized, tubeGeo(pts, 0.005, high ? 8 : 5, high ? 4 : 3))
      }
      // Center stainless dome cap medallion (top at z = 2.700 exact) & 4 rim clips.
      b.add('ac-hardware', kit.chrome, cylGeo(fx, fy, 2.696, 0.066, 0.072, 0.008, 'z', high ? 16 : 8))
      if (high) {
        for (let i = 0; i < 4; i++) {
          const a = i * (Math.PI / 2)
          b.add('ac-hardware', kit.chrome, boxGeo(
            fx + Math.cos(a) * 0.522, fy + Math.sin(a) * 0.522, 2.612,
            0.022, 0.022, 0.020, 0, 0, a,
          ))
        }
      }
    }

    if (low) {
      b.emit(g)
      return this.placeLocal(g, mod)
    }

    // -------------------------------------------------------------------------
    // 5. Service manifold, pressure gauges, insulated hoses & gleaming copper pipes
    // -------------------------------------------------------------------------
    // Recessed galvanized manifold backing plate on front-left lower bay.
    b.add('ac-skid-frame', kit.galvanized, boxGeo(0.08, -0.404, 0.56, 0.62, 0.010, 0.48))

    // Twin analog refrigerant pressure gauges (red discharge & blue suction)
    // piped directly into the top brass ports of the red & blue shutoff valves.
    const gauges: Array<[number, number, AcDecalCell]> = [
      [0.02, -0.10, AC_DECAL_CELLS.gaugeHigh],
      [0.20, 0.14, AC_DECAL_CELLS.gaugeLow],
    ]
    for (const [gx, vx, cell] of gauges) {
      b.add('ac-hardware', kit.chrome, cylGeo(gx, -0.422, 0.70, 0.048, 0.048, 0.032, 'y', high ? 18 : 10))
      if (high) {
        b.add('ac-brass', kit.brass, cylGeo(gx, -0.422, 0.635, 0.010, 0.010, 0.044, 'z', 8))
        b.add('ac-brass', kit.brass, cylGeo(gx, -0.422, 0.652, 0.015, 0.015, 0.016, 'z', 6))
      }
      b.add('ac-decals', kit.decal, decalQuadGeometry(0.078, 0.078, gx, -0.439, 0.70, 0, cell))
      // Fine capillary copper pressure tap tube descending cleanly into its valve top nut.
      if (high) {
        b.add('ac-brass', kit.brass, cylGeo(vx, -0.422, 0.493, 0.012, 0.012, 0.014, 'z', 6))
        addTube('ac-copper', kit.copper, [
          [gx, -0.422, 0.616],
          [gx, -0.424, 0.560],
          [(gx + vx) * 0.5, -0.424, 0.530],
          [vx, -0.422, 0.512],
          [vx, -0.422, 0.490],
        ], 0.006, 12, 6)
      }
    }

    // Twin brass shutoff service valves with red (high-pressure) & blue (low-pressure) valve wheels.
    for (const [vx, mat, bucketName] of [
      [-0.10, kit.accentRed, 'ac-accent-red'],
      [0.14, kit.accentBlue, 'ac-accent-blue'],
    ] as const) {
      b.add('ac-brass', kit.brass, boxGeo(vx, -0.422, 0.46, 0.052, 0.044, 0.054))
      if (high) {
        b.add('ac-brass', kit.brass, cylGeo(vx, -0.448, 0.46, 0.014, 0.014, 0.020, 'y', 6))
        b.add('ac-brass', kit.brass, cylGeo(vx, -0.422, 0.422, 0.018, 0.018, 0.024, 'z', 6))
      }
      b.add(bucketName, mat, cylGeo(vx, -0.462, 0.46, 0.026, 0.026, 0.012, 'y', high ? 14 : 8))
      if (high) b.add('ac-hardware', kit.chrome, cylGeo(vx, -0.469, 0.46, 0.008, 0.008, 0.004, 'y', 6))
    }

    if (high) {
      // Brass bulkhead fitting for secondary copper equalizer line + rubber gland boots for hoses & wires.
      b.add('ac-brass', kit.brass, cylGeo(-0.18, -0.412, 0.36, 0.018, 0.018, 0.026, 'y', 6))
      b.add('ac-base-rubber', m.black, cylGeo(0.14, -0.422, 0.402, 0.029, 0.027, 0.028, 'z', 12))
      for (const [gx, gz, r] of [
        [0.28, 0.42, 0.030],
        [0.39, 0.38, 0.020],
        [0.35, 0.34, 0.018],
        [1.84, 0.30, 0.026],
      ] as const) {
        b.add('ac-base-rubber', m.black, cylGeo(gx, -0.409, gz, r, r * 1.12, 0.024, 'y', 12))
      }
    }

    // Twin thick white UV-insulated refrigerant suction hoses curving cleanly down to the skid rail (Image 2).
    addTube('ac-insulation', kit.insulation, [
      [0.14, -0.422, 0.404],
      [0.14, -0.440, 0.29],
      [0.24, -0.444, 0.145],
      [0.72, -0.440, 0.125],
      [1.46, -0.440, 0.125],
      [1.64, -0.34, 0.115],
      [1.64, -0.04, 0.115],
    ], 0.024, 26, 10)
    addTube('ac-insulation', kit.insulation, [
      [0.28, -0.400, 0.42],
      [0.28, -0.442, 0.27],
      [0.40, -0.444, 0.195],
      [1.12, -0.440, 0.185],
      [1.34, -0.34, 0.170],
      [1.34, 0.04, 0.170],
    ], 0.020, 24, 10)
    if (high) {
      // Black rubber pipe collar clamps binding the white insulated lines along the front rail.
      for (const cx of [0.46, 0.88, 1.24]) {
        b.add('ac-base-rubber', m.black, cylGeo(cx, -0.440, 0.125, 0.029, 0.029, 0.022, 'x', 10))
        if (cx < 1.18) b.add('ac-base-rubber', m.black, cylGeo(cx, -0.440, 0.185, 0.025, 0.025, 0.022, 'x', 10))
        b.add('ac-skid-frame', kit.galvanized, boxGeo(cx, -0.425, 0.155, 0.024, 0.036, 0.095))
      }
    }

    // Gleaming bare copper refrigerant liquid line sweeping across front & +x right base skid rail (Image 2).
    addTube('ac-copper', kit.copper, [
      [-0.10, -0.422, 0.42],
      [-0.10, -0.452, 0.23],
      [-0.01, -0.452, 0.088],
      [0.95, -0.452, 0.082],
      [2.28, -0.448, 0.082],
      [2.432, -0.34, 0.082],
      [2.432, 0.50, 0.082],
      [2.432, 1.28, 0.082],
      [2.24, 1.33, 0.082],
    ], 0.0145, 36, 8)
    // Secondary copper hot-gas / equalizer line sweeping around the -x left base skid rail.
    addTube('ac-copper', kit.copper, [
      [-0.18, -0.400, 0.36],
      [-0.18, -0.446, 0.20],
      [-0.34, -0.446, 0.102],
      [-0.432, -0.33, 0.102],
      [-0.432, 0.50, 0.102],
      [-0.432, 1.28, 0.102],
      [-0.24, 1.33, 0.102],
    ], 0.0115, 28, 8)
    if (high) {
      // Brass union couplings & galvanized U-clamps along copper runs.
      for (const ux of [0.35, 1.55]) {
        b.add('ac-brass', kit.brass, cylGeo(ux, -0.452, 0.082, 0.020, 0.020, 0.036, 'x', 6))
      }
      for (const uy of [0.05, 0.92]) {
        b.add('ac-brass', kit.brass, cylGeo(2.432, uy, 0.082, 0.020, 0.020, 0.036, 'y', 6))
        b.add('ac-skid-frame', kit.galvanized, boxGeo(2.416, uy, 0.102, 0.034, 0.022, 0.056))
      }
    }

    // Rear-right grey PVC condensate drain line exiting the drip pan rail & turning into the skid bay.
    addTube('ac-conduit', kit.conduit, [
      [2.08, 1.37, 0.24],
      [2.08, 1.432, 0.21],
      [2.08, 1.432, 0.105],
      [1.62, 1.432, 0.098],
      [1.54, 1.32, 0.098],
    ], 0.016, 16, 8)

    // -------------------------------------------------------------------------
    // 6. Weatherproof electrical disconnect box, flexible conduit & color-coded wires
    // -------------------------------------------------------------------------
    // Vertical galvanized Unistrut post bolted to front-right skid rail (Image 1).
    b.add('ac-skid-frame', kit.galvanized, boxGeo(2.22, -0.418, 0.495, 0.048, 0.034, 0.64))
    if (high) b.add('ac-skid-frame', kit.galvanized, boxGeo(2.22, -0.418, 0.181, 0.092, 0.092, 0.012))
    // Weatherproof isolator enclosure box (y_min = -0.472, strictly inside -0.475).
    b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(2.22, -0.438, 0.60, 0.20, 0.068, 0.28, NOM_W1, NOM_H))
    b.add('ac-skid-frame', kit.galvanized, boxGeo(2.22, -0.440, 0.746, 0.212, 0.078, 0.014))
    // Isolator decal placard + safety-yellow switch collar + 3D red rotary isolator handle.
    b.add('ac-decals', kit.decal, decalQuadGeometry(0.165, 0.11, 2.22, -0.473, 0.645, 0, AC_DECAL_CELLS.isolator))
    b.add('ac-safety-yellow', m.psu, boxGeo(2.22, -0.4735, 0.535, 0.066, 0.008, 0.066))
    b.add('ac-accent-red', kit.accentRed, boxGeo(2.22, -0.476, 0.535, 0.044, 0.012, 0.016, 0, 0.45, 0))
    if (high) {
      // Cable glands under disconnect box.
      b.add('ac-base-rubber', m.black, cylGeo(2.19, -0.442, 0.450, 0.020, 0.018, 0.024, 'z', 10))
      b.add('ac-base-rubber', m.black, cylGeo(2.26, -0.442, 0.450, 0.018, 0.016, 0.024, 'z', 10))
    }

    // Grey flexible conduit U-loop from disconnect box into lower right cabinet knockout (Image 1).
    addTube('ac-conduit', kit.conduit, [
      [2.19, -0.442, 0.442],
      [2.16, -0.450, 0.20],
      [2.02, -0.450, 0.155],
      [1.87, -0.444, 0.20],
      [1.84, -0.400, 0.30],
    ], 0.0155, 20, 8)
    // Rigid vertical galvanized conduit feeder descending into skid channel.
    b.add('ac-skid-frame', kit.galvanized, cylGeo(2.26, -0.442, 0.30, 0.013, 0.013, 0.30, 'z', high ? 8 : 5))

    // Vivid orange armored control cables looping cleanly from their twin glands along the front base rail (Image 2).
    addTube('ac-wire-orange', kit.wireOrange, [
      [0.39, -0.400, 0.38],
      [0.42, -0.452, 0.22],
      [0.58, -0.456, 0.108],
      [1.35, -0.456, 0.106],
      [2.10, -0.452, 0.125],
      [2.24, -0.446, 0.16],
    ], 0.0085, 24, 6)
    if (high) {
      addTube('ac-wire-orange', kit.wireOrange, [
        [0.35, -0.400, 0.34],
        [0.37, -0.448, 0.18],
        [0.52, -0.454, 0.068],
        [1.22, -0.454, 0.068],
        [1.56, -0.36, 0.068],
      ], 0.0068, 20, 6)
    }

    // Blue BMS / low-voltage communication wires routed along +x right base channel (Image 2).
    if (high) b.add('ac-base-rubber', m.black, cylGeo(2.408, -0.18, 0.34, 0.020, 0.022, 0.020, 'x', 8))
    addTube('ac-wire-blue', kit.wireBlue, [
      [2.400, -0.18, 0.34],
      [2.438, -0.14, 0.21],
      [2.438, 0.04, 0.128],
      [2.438, 0.65, 0.124],
      [2.438, 1.15, 0.128],
      [2.32, 1.38, 0.120],
    ], 0.0075, 24, 6)
    if (high) {
      addTube('ac-wire-blue', kit.wireBlue, [
        [2.400, -0.14, 0.32],
        [2.436, -0.06, 0.17],
        [2.436, 0.38, 0.105],
        [2.436, 0.96, 0.105],
        [2.34, 1.24, 0.105],
      ], 0.0062, 20, 6)
    }

    // Heavy matte-black 3-phase power cable routed neatly along the rear skid rail.
    if (high) b.add('ac-base-rubber', m.black, cylGeo(-0.18, 1.408, 0.34, 0.024, 0.026, 0.022, 'y', 8))
    addTube('ac-base-rubber', m.black, [
      [-0.18, 1.400, 0.34],
      [-0.18, 1.444, 0.19],
      [0.02, 1.445, 0.115],
      [0.95, 1.445, 0.115],
      [1.18, 1.35, 0.110],
    ], 0.011, 20, 6)

    // -------------------------------------------------------------------------
    // 7. Lower door ventilation louvers, recessed latches & industrial decals
    // -------------------------------------------------------------------------
    for (const side of [-1, 1] as const) {
      const yFace = side < 0 ? -0.402 : 1.402
      const yaw = side < 0 ? 0 : Math.PI

      // Stamped compressor intake louver strip on center lower access door.
      b.add('ac-base-rubber', m.black, boxGeo(1.00, yFace, 0.44, 0.56, 0.008, 0.21))
      for (let i = 0; i < 6; i++) {
        if (!high && i % 2 === 1) continue
        b.add('ac-louver-light', kit.louverLight, boxGeo(1.00, yFace + side * 0.004, 0.355 + i * 0.034, 0.54, 0.014, 0.008, side * 0.45, 0, 0))
      }

      // Recessed quarter-turn cabinet handles & chrome cam locks on service panels.
      const handleXs = side < 0 ? [0.46, 1.36, 1.98] : [0.46, 1.36, 2.18]
      for (const hx of handleXs) {
        const xPos = side < 0 ? hx : 2.0 - hx
        b.add('ac-base-rubber', m.black, boxGeo(xPos, yFace + side * 0.004, 0.58, 0.042, 0.014, 0.118))
        if (high) b.add('ac-hardware', kit.chrome, cylGeo(xPos, yFace + side * 0.011, 0.54, 0.009, 0.009, 0.006, 'y', 8))
      }

      // Industrial nameplate & dual hazard warning decals.
      const npX = side < 0 ? 1.80 : 0.20
      b.add('ac-decals', kit.decal, decalQuadGeometry(0.36, 0.16, npX, yFace + side * 0.001, 0.72, yaw, AC_DECAL_CELLS.nameplate))
      b.add('ac-decals', kit.decal, decalQuadGeometry(0.24, 0.135, 1.00, yFace + side * 0.001, 0.72, yaw, AC_DECAL_CELLS.hazard))
    }

    b.emit(g)
    return this.placeLocal(g, mod)
  }
}
