import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { isWallAcUnit } from '../../../sim/acUnits.ts'
import type { Module } from '../../../sim/types.ts'
import { isHighDetail, isLowDetail } from '../tierGeometry.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import {
  AC_DECAL_CELLS,
  acUnitMaterials,
  decalQuadGeometry,
  outwardFaceGeometry,
  weldedPlateGeometry,
} from './AcUnitArt.ts'

const NOM_W1 = 0.70
const NOM_H = 0.70

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = geo.index ? geo.toNonIndexed() : geo.clone()
  if (!out.getAttribute('normal')) out.computeVertexNormals()
  if (!out.getAttribute('uv')) {
    const count = out.getAttribute('position').count
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
  }
  geo.dispose()
  return out
}

function mergeAndDispose(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0]!
  const prepared = parts.map(normalizeForMerge)
  const merged = mergeGeometries(prepared, false)
  for (const part of prepared) part.dispose()
  if (!merged) throw new Error('AcUnitCompactModel: failed to merge geometry bucket')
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
  radialSegs = 12,
): THREE.BufferGeometry {
  const rSeg = isHighDetail() ? Math.max(12, radialSegs) : radialSegs
  const curve = new THREE.CatmullRomCurve3(
    points.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
    false,
    'catmullrom',
    0.22,
  )
  return new THREE.TubeGeometry(curve, tubularSegs, radius, rSeg, false)
}

/**
 * Front cabinet face plate with a genuine smooth circular aperture punched
 * through it (`Shape` + circular `Path` hole -> `ExtrudeGeometry`), aligned on
 * the X-Z plane facing outward toward `+y`.
 */
function frontCircularCutoutPanel(
  cx: number, yBack: number, zCenter: number,
  w: number, h: number, thickness: number,
  holeCx: number, holeCz: number, holeR: number,
  curveSegs: number,
): THREE.BufferGeometry {
  const hw = w * 0.5
  const hh = h * 0.5
  const cr = 0.016 // gentle formed sheet-metal corner radius
  const shape = new THREE.Shape()
  shape.moveTo(-hw + cr, -hh)
  shape.lineTo(hw - cr, -hh)
  shape.quadraticCurveTo(hw, -hh, hw, -hh + cr)
  shape.lineTo(hw, hh - cr)
  shape.quadraticCurveTo(hw, hh, hw - cr, hh)
  shape.lineTo(-hw + cr, hh)
  shape.quadraticCurveTo(-hw, hh, -hw, hh - cr)
  shape.lineTo(-hw, -hh + cr)
  shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh)

  const hole = new THREE.Path()
  hole.absarc(holeCx - cx, holeCz - zCenter, holeR, 0, Math.PI * 2, true)
  shape.holes.push(hole)

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: curveSegs,
  })
  // Remap UVs to physical [0, 1] scale matching weldedPlateGeometry so the baked
  // enamel steel grain matches the rest of the cabinet with zero stretching.
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i)
    const py = pos.getY(i)
    const u = Math.min(1, Math.max(0, (px + hw) / NOM_W1))
    const v = Math.min(1, Math.max(0, (py + hh) / NOM_H))
    uv.setXY(i, u, v)
  }
  uv.needsUpdate = true
  // ExtrudeGeometry builds in X-Y with extrusion along +Z.
  // Rotate -PI/2 around X so local +Y -> +Z (up) and local +Z -> -Y; instead
  // rotate +PI/2 around X and flip Z? Let's keep outward winding exact:
  // rotateX(Math.PI / 2): (x, y, z) -> (x, -z, y) -> front face at z=thickness moves to y=-thickness.
  // To place the extruded front facing +y (from yBack to yBack + thickness),
  // rotateX(Math.PI / 2) puts z=0 at y=0 and z=thickness at y=-thickness, so translate
  // by (cx, yBack + thickness, zCenter) and mirror? No — rotateX(-Math.PI / 2):
  // (x, y, z) -> (x, z, -y) — which flips Z upside down; flip holeCz accordingly!
  // Let's check: rotateX(Math.PI / 2) sends (x, y, z) -> (x, -z, y).
  // Wait: if we want +z_extrude to map to +y AND +y_shape to map to +z without inversion:
  // (x, y, z) -> (x, z, y) has det = -1 (reflection).
  // A proper rotation with det = +1 mapping +z_extrude -> +y and +y_shape -> +z is:
  // rotateZ(Math.PI) then rotateX(-Math.PI / 2): (-x, z, y) -> mirrors X!
  // So build the shape with negated X (hole at -(holeCx - cx)), then rotateY(Math.PI) -> (-x, y, -z)
  // then rotateX(Math.PI / 2) -> (-x, z, y) — det = +1, +z_extrude -> +y, +y_shape -> +z, outward normals intact!
  // Let's apply that directly cleanly by negating holeX in the shape above? Even simpler:
  // Build a fresh shape with local sx = -(worldX - cx), then rotateY(PI) then rotateX(PI/2)!
  geo.dispose()

  const s2 = new THREE.Shape()
  s2.moveTo(-hw + cr, -hh)
  s2.lineTo(hw - cr, -hh)
  s2.quadraticCurveTo(hw, -hh, hw, -hh + cr)
  s2.lineTo(hw, hh - cr)
  s2.quadraticCurveTo(hw, hh, hw - cr, hh)
  s2.lineTo(-hw + cr, hh)
  s2.quadraticCurveTo(-hw, hh, -hw, hh - cr)
  s2.lineTo(-hw, -hh + cr)
  s2.quadraticCurveTo(-hw, -hh, -hw + cr, -hh)

  const h2 = new THREE.Path()
  h2.absarc(-(holeCx - cx), holeCz - zCenter, holeR, 0, Math.PI * 2, true)
  s2.holes.push(h2)

  const g2 = new THREE.ExtrudeGeometry(s2, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: curveSegs,
  })
  const p2 = g2.getAttribute('position') as THREE.BufferAttribute
  const u2 = g2.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < p2.count; i++) {
    const px = -p2.getX(i)
    const py = p2.getY(i)
    u2.setXY(i, Math.min(1, Math.max(0, (px + hw) / NOM_W1)), Math.min(1, Math.max(0, (py + hh) / NOM_H)))
  }
  u2.needsUpdate = true
  // det = +1 proper rotation: (x, y, z) -> (-x, z, y)
  g2.rotateY(Math.PI)
  g2.rotateX(Math.PI / 2)
  g2.translate(cx, yBack, zCenter)
  return g2
}

/** Rolled Venturi circular bezel collar around the front fan opening (axis = +y). */
function frontBellmouthGeometry(
  cx: number, yFront: number, cz: number, rHole: number, radialSegs: number,
): THREE.BufferGeometry {
  // LatheGeometry revolves (radius, y) around +Y, which is ALREADY our fan axis (+y)!
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(rHole - 0.008, yFront - 0.012),
    new THREE.Vector2(rHole + 0.014, yFront - 0.002),
    new THREE.Vector2(rHole + 0.013, yFront + 0.010),
    new THREE.Vector2(rHole + 0.005, yFront + 0.018),
    new THREE.Vector2(rHole - 0.004, yFront + 0.016),
    new THREE.Vector2(rHole - 0.009, yFront + 0.004),
  ]
  const geo = new THREE.LatheGeometry(profile, radialSegs)
  geo.translate(cx, 0, cz)
  return geo
}

/** Deep inward-facing cylindrical dark fan throat behind the circular front opening (axis = +y). */
function frontInnerThroatGeometry(
  cx: number, yBack: number, yFront: number, cz: number, rThroat: number, radialSegs: number,
): THREE.BufferGeometry {
  // Increasing Y on LatheGeometry faces outward; decreasing Y faces INWARD toward the fan axis!
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(rThroat, yFront + 0.006),
    new THREE.Vector2(rThroat - 0.004, (yFront + yBack) * 0.5),
    new THREE.Vector2(rThroat, yBack),
  ]
  const geo = new THREE.LatheGeometry(profile, radialSegs)
  geo.translate(cx, 0, cz)
  return geo
}

/** One broad, swept, pitched split-AC condenser fan blade around `(cx, y0, cz)` with axis `+y`. */
function compactFanBladeGeometry(
  cx: number, y0: number, cz: number, angle: number, rTip: number, high: boolean,
): THREE.BufferGeometry {
  const span = rTip - 0.052
  const geo = new THREE.BoxGeometry(span, 0.008, 0.118, high ? 5 : 2, 1, high ? 3 : 1)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i)
    const ly = pos.getY(i)
    const lz = pos.getZ(i)
    const u = (lx + span * 0.5) / span // 0 at hub -> 1 at tip
    // Broad paddle chord widening toward rounded tip (matches split-AC 3-blade condenser fan).
    const chordScale = 0.52 + 0.62 * Math.sin(Math.min(1, u * 0.88 + 0.16) * Math.PI * 0.72)
    const sz = lz * chordScale
    const sweepZ = -0.028 * u * u
    // Airfoil pitch twist: 30° near hub, 17° at tip, pushing air out along +y.
    const pitch = (30 - 13 * u) * (Math.PI / 180)
    const ry = ly * Math.cos(pitch) + sz * Math.sin(pitch)
    const rz = -ly * Math.sin(pitch) + sz * Math.cos(pitch) + sweepZ
    const rx = 0.052 + u * span
    pos.setXYZ(i, rx, ry, rz)
  }
  geo.computeVertexNormals()
  geo.rotateY(angle)
  geo.translate(cx, y0, cz)
  return geo
}

/** Circular disc on the X-Z plane facing `+y`. */
function circleFacingPlusY(cx: number, y: number, cz: number, radius: number, segs: number): THREE.BufferGeometry {
  // CircleGeometry lies on X-Y facing +Z; rotateX(-PI/2) faces +Y cleanly with det=+1.
  const geo = new THREE.CircleGeometry(radius, segs)
  geo.rotateX(-Math.PI / 2)
  geo.translate(cx, y, cz)
  return geo
}

/** Circular flat ring on the X-Z plane facing `+y` (used for crisp Low-LOD circular grille rim). */
function ringFacingPlusY(
  cx: number, y: number, cz: number, rInner: number, rOuter: number, segs: number,
): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(rInner, rOuter, segs)
  geo.rotateX(-Math.PI / 2)
  geo.translate(cx, y, cz)
  return geo
}

/** Circular wire torus ring on the X-Z plane centered at `(cx, y, cz)`. */
function torusFacingPlusY(
  cx: number, y: number, cz: number, radius: number, tubeR: number, radialSegs: number, tubularSegs: number,
): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(radius, tubeR, radialSegs, tubularSegs)
  geo.rotateX(Math.PI / 2)
  geo.translate(cx, y, cz)
  return geo
}

/** Collects sub-parts into material-grouped meshes matching `AcUnitModel`. */
class CompactAcBuilder {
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
 * Compact split-system outdoor AC condenser unit (小型空调风机, 1 × 1 m):
 * supports both ground mounting (black anti-vibration sleeper feet, z = 0..0.66 m)
 * and wall hanging (galvanized triangular L-brackets with diagonal struts flush at
 * y = -0.500, z = 0.06..0.94 m).
 *
 * Features a genuine circular-cutout front enamel sheet, rolled Venturi circular bezel,
 * concentric circular wire grille with arched spokes and center circular medallion,
 * 3D swept axial condenser fan blades inside a deep cylindrical shroud, left/rear
 * hydrophilic coil fins with stamped louvers and guard bars, front-right vent slots,
 * twin brass flare service valves, curved insulated refrigerant lines, PVC drain line,
 * electrical terminal cover, and color-coded power/control cables.
 */
export function buildCompactAcUnit(
  mod: Extract<Module, { type: 'ac-unit' }>,
  mats: ModelMaterials,
): THREE.Group {
  const g = new THREE.Group()
  const kit = acUnitMaterials(mats)
  const b = new CompactAcBuilder()
  const high = isHighDetail()
  const low = isLowDetail()
  const wall = isWallAcUnit(mod.cfg)

  const addTube = (
    name: string,
    material: THREE.Material,
    points: readonly (readonly [number, number, number])[],
    radius: number,
    tubularSegs: number,
    radialSegs = 10,
  ): void => {
    const tSegs = high ? tubularSegs : low ? Math.max(5, Math.round(tubularSegs * 0.35)) : Math.max(6, Math.round(tubularSegs * 0.55))
    const rSegs = high ? radialSegs : low ? 4 : Math.max(5, Math.round(radialSegs * 0.55))
    b.add(name, material, tubeGeo(points, radius, tSegs, rSegs))
  }

  // Cabinet placement in local coordinates:
  // - Ground: sits on 0.056 m rubber sleeper feet (min.z = 0.000, max.z = 0.660), centered around y = -0.01
  // - Wall:   brackets flush at y = -0.500, 80 mm airflow gap, cabinet y = -0.420..-0.110, z = 0.340..0.940
  const cabW = 0.80
  const cabD = 0.31
  const cabH = 0.596
  const cabCx = -0.025
  const cabX0 = cabCx - cabW * 0.5 // -0.425
  const cabX1 = cabCx + cabW * 0.5 // +0.375
  const cabY0 = wall ? -0.420 : -0.165 // rear coil face
  const cabY1 = cabY0 + cabD           // front fan face: -0.110 (wall) / +0.145 (ground)
  const cabCy = (cabY0 + cabY1) * 0.5
  const cabZ0 = wall ? 0.340 : 0.060
  const cabZ1 = cabZ0 + cabH           // 0.936 (wall) / 0.656 (ground); top lid reaches 0.940 / 0.660 exact
  const cabCz = (cabZ0 + cabZ1) * 0.5

  const fanCx = cabCx - 0.105 // -0.130
  const fanCz = cabZ0 + 0.302
  const fanR = 0.228          // 456 mm circular fan opening

  const domeY = (r: number): number => {
    const t = Math.min(1, r / (fanR + 0.012))
    return cabY1 + 0.012 + 0.026 * Math.cos(t * Math.PI * 0.5)
  }

  // ---------------------------------------------------------------------------
  // 1. Mount supports: ground rubber sleepers OR wall triangular L-brackets
  // ---------------------------------------------------------------------------
  const supportXs = [cabCx - 0.27, cabCx + 0.27]

  if (!wall) {
    // Ground-mounted black rubber/composite anti-vibration sleeper feet (min.z = 0.000 exact).
    for (const sx of supportXs) {
      if (low) {
        b.add('ac-base-rubber', mats.black, boxGeo(sx, cabCy, 0.028, 0.072, 0.37, 0.056))
      } else {
        // Stepped black EPDM sleeper plinth
        b.add('ac-base-rubber', mats.black, boxGeo(sx, cabCy, 0.018, 0.082, 0.386, 0.036))
        b.add('ac-base-rubber', mats.black, boxGeo(sx, cabCy, 0.044, 0.062, 0.364, 0.016))
        // Galvanized L-foot mounting brackets & chrome anchor bolts
        b.add('ac-skid-frame', kit.galvanized, boxGeo(sx, cabCy, 0.056, 0.052, 0.342, 0.008))
        for (const dy of [-0.145, 0.145]) {
          b.add('ac-skid-frame', kit.galvanized, boxGeo(sx, cabCy + dy, 0.060, 0.052, 0.046, 0.012))
          if (high) {
            b.add('ac-hardware', kit.chrome, cylGeo(sx, cabCy + dy, 0.070, 0.0065, 0.0065, 0.009, 'z', 6))
          }
        }
      }
    }
  } else {
    // Wall-mounted galvanized steel triangular L-brackets with diagonal support struts
    // anchored flush at y = -0.500 (min.y = -0.500 exact, z = 0.060..0.340).
    const wallY = -0.500
    const railZ0 = 0.060
    const railZ1 = cabZ0 - 0.004
    const armY1 = cabY1 + 0.010
    for (const sx of supportXs) {
      // Vertical wall mounting rail (flush at y = -0.500)
      b.add('ac-skid-frame', kit.galvanized, boxGeo(sx, wallY + 0.014, (railZ0 + railZ1) * 0.5, 0.042, 0.028, railZ1 - railZ0))
      // Horizontal cantilever arm under cabinet
      const armLen = armY1 - wallY
      b.add('ac-skid-frame', kit.galvanized, boxGeo(sx, (wallY + armY1) * 0.5, cabZ0 - 0.022, 0.042, armLen, 0.026))
      // Diagonal triangular support strut connecting lower vertical rail to outer horizontal arm
      const p0y = wallY + 0.024
      const p0z = railZ0 + 0.032
      const p1y = armY1 - 0.036
      const p1z = cabZ0 - 0.030
      const dy = p1y - p0y
      const dz = p1z - p0z
      const strutLen = Math.hypot(dy, dz)
      const pitch = Math.atan2(dz, dy)
      b.add('ac-skid-frame', kit.galvanized, boxGeo(
        sx, (p0y + p1y) * 0.5, (p0z + p1z) * 0.5,
        0.026, strutLen, 0.024, pitch, 0, 0,
      ))
      if (!low) {
        // Vertical rail flange lips + wall anchor bolts + rubber vibration pads under cabinet feet
        b.add('ac-base-rubber', mats.black, boxGeo(sx, cabY0 + 0.045, cabZ0 - 0.004, 0.046, 0.046, 0.010))
        b.add('ac-base-rubber', mats.black, boxGeo(sx, cabY1 - 0.045, cabZ0 - 0.004, 0.046, 0.046, 0.010))
        if (high) {
          // Wall expansion anchor bolts with washers on the vertical rail
          for (const bz of [railZ0 + 0.035, railZ0 + 0.145, railZ1 - 0.035]) {
            b.add('ac-hardware', kit.chrome, cylGeo(sx, wallY + 0.031, bz, 0.008, 0.008, 0.008, 'y', 6))
          }
          // Cabinet base tie-down bolts & diagonal strut pivot bolts
          for (const by of [cabY0 + 0.045, cabY1 - 0.045]) {
            b.add('ac-hardware', kit.chrome, cylGeo(sx, by, cabZ0 - 0.039, 0.0065, 0.0065, 0.010, 'z', 6))
          }
          b.add('ac-hardware', kit.chrome, cylGeo(sx, p0y + 0.008, p0z + 0.008, 0.006, 0.006, 0.036, 'x', 6))
          b.add('ac-hardware', kit.chrome, cylGeo(sx, p1y - 0.004, p1z, 0.006, 0.006, 0.036, 'x', 6))
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Low-detail fast path (clean silhouette with genuine circular fan & key details)
  // ---------------------------------------------------------------------------
  if (low) {
    // Closed welded-steel cabinet body
    b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabCx, cabCy, cabCz + 0.002, cabW, cabD, cabH + 0.004, NOM_W1, NOM_H))
    // True 16-segment circular dark fan cavity + circular bezel ring + center circular hub cap
    b.add('ac-fan-plenum', mats.black, circleFacingPlusY(fanCx, cabY1 + 0.002, fanCz, fanR, 16))
    b.add('ac-fan-guard', kit.galvanized, ringFacingPlusY(fanCx, cabY1 + 0.005, fanCz, fanR - 0.014, fanR + 0.010, 16))
    b.add('ac-plates-1x1', kit.panel1x1, circleFacingPlusY(fanCx, cabY1 + 0.007, fanCz, 0.058, 16))
    // Left and rear coil fin quads
    b.add('ac-coil-fins', kit.coilFins, outwardFaceGeometry(cabX0 - 0.002, cabCy, cabCz, 0.004, cabD * 0.72, cabH * 0.78, 'x', -1, 0.7, 0.7))
    b.add('ac-coil-fins', kit.coilFins, outwardFaceGeometry(cabCx - 0.05, cabY0 - 0.002, cabCz, cabW * 0.72, 0.004, cabH * 0.78, 'y', -1, 0.7, 0.7))
    // Simplified refrigerant line + power wire
    if (wall) {
      addTube('ac-insulation', kit.insulation, [
        [cabX1, cabCy + 0.02, cabZ0 + 0.14],
        [cabX1 + 0.065, cabCy - 0.02, cabZ0 + 0.14],
        [cabX1 + 0.065, -0.478, cabZ0 + 0.22],
        [cabX1 + 0.065, -0.478, cabZ1 - 0.04],
      ], 0.015, 6, 4)
      addTube('ac-base-rubber', mats.black, [
        [cabX1, cabCy + 0.04, cabZ0 + 0.34],
        [cabX1 + 0.05, cabCy - 0.04, cabZ0 + 0.22],
        [cabX1 + 0.05, -0.482, cabZ0 + 0.20],
      ], 0.006, 5, 4)
    } else {
      addTube('ac-insulation', kit.insulation, [
        [cabX1, cabCy + 0.02, cabZ0 + 0.14],
        [cabX1 + 0.065, cabCy - 0.02, cabZ0 + 0.12],
        [cabX1 + 0.065, cabY0 - 0.025, cabZ0 + 0.08],
      ], 0.015, 5, 4)
      addTube('ac-base-rubber', mats.black, [
        [cabX1, cabCy + 0.04, cabZ0 + 0.34],
        [cabX1 + 0.052, cabCy - 0.04, cabZ0 + 0.18],
        [cabX1 + 0.052, cabY0 - 0.022, cabZ0 + 0.12],
      ], 0.006, 5, 4)
    }
    b.emit(g)
    return g
  }

  // ---------------------------------------------------------------------------
  // 3. Formed sheet-metal cabinet shell with TRUE circular front fan aperture
  // ---------------------------------------------------------------------------
  const frontThick = 0.014
  const curveSegs = high ? 40 : 18

  // Dark internal structural core behind the right compressor bay & cabinet edges
  // (carefully kept clear of the circular fan throat on the left so the opening is truly hollow!)
  b.add('ac-core', mats.darkSteel, boxGeo(cabCx + 0.235, cabCy, cabCz, 0.30, cabD - 0.028, cabH - 0.024))
  // Bottom drip pan & formed base tray
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabCx, cabCy, cabZ0 + 0.010, cabW - 0.006, cabD - 0.006, 0.020, NOM_W1, NOM_H))
  // Overhanging formed top lid cap (reaches exact max.z = 0.660 ground / 0.940 wall)
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabCx, cabCy, cabZ1 - 0.008, cabW + 0.012, cabD + 0.012, 0.020, NOM_W1, NOM_H))
  if (high) {
    // Subtle stamped top stiffening channels & corner lid screws (top flush at max.z = cabZ1 + 0.004)
    for (const ry of [-0.075, 0.075]) {
      b.add('ac-louver-light', kit.louverLight, boxGeo(cabCx, cabCy + ry, cabZ1 + 0.003, cabW - 0.14, 0.026, 0.002))
    }
    for (const rx of [cabX0 + 0.024, cabX1 - 0.024]) {
      for (const ry of [cabY0 + 0.022, cabY1 - 0.022]) {
        b.add('ac-hardware', kit.chrome, cylGeo(rx, ry, cabZ1 + 0.003, 0.004, 0.004, 0.002, 'z', 6))
      }
    }
  }

  // Front welded-enamel panel with ACTUAL smooth circular cutout hole!
  b.add(
    'ac-plates-1x1',
    kit.panel1x1,
    frontCircularCutoutPanel(cabCx, cabY1 - frontThick, cabCz, cabW, cabH, frontThick, fanCx, fanCz, fanR, curveSegs),
  )

  // Vertical formed service-panel seam groove + subtle blue industrial accent bar on front-right
  b.add('ac-core', mats.darkSteel, boxGeo(cabCx + 0.162, cabY1 + 0.0005, cabCz, 0.005, 0.003, cabH - 0.024))
  b.add('ac-accent-blue', kit.accentBlue, boxGeo(cabCx + 0.278, cabY1 + 0.0018, cabZ1 - 0.052, 0.185, 0.004, 0.016))

  // Front-right stamped horizontal ventilation slots (like Reference Photo 1 lower right)
  const slotCx = cabCx + 0.280
  const slotZ0 = cabZ0 + 0.048
  const slotZ1 = cabZ0 + 0.245
  b.add('ac-base-rubber', mats.black, boxGeo(slotCx, cabY1 + 0.0005, (slotZ0 + slotZ1) * 0.5, 0.138, 0.006, slotZ1 - slotZ0))
  const frontLouverCount = high ? 11 : 6
  for (let i = 0; i < frontLouverCount; i++) {
    const lz = slotZ0 + 0.012 + (i / (frontLouverCount - 1)) * (slotZ1 - slotZ0 - 0.024)
    b.add('ac-louver-light', kit.louverLight, boxGeo(slotCx, cabY1 + 0.0035, lz, 0.132, 0.011, 0.006, -0.45, 0, 0))
  }

  // Front-right industrial nameplate & dual hazard decals (crisp & readable like Photo 5)
  b.add('ac-decals', kit.decal, decalQuadGeometry(0.165, 0.072, cabCx + 0.280, cabY1 + 0.0025, cabZ1 - 0.125, Math.PI, AC_DECAL_CELLS.nameplate))
  b.add('ac-decals', kit.decal, decalQuadGeometry(0.132, 0.072, cabCx + 0.280, cabY1 + 0.0025, cabZ1 - 0.225, Math.PI, AC_DECAL_CELLS.hazard))

  // ---------------------------------------------------------------------------
  // 4. Left (-x) intake louver bay & rear (-y) condenser coil fin banks
  // ---------------------------------------------------------------------------
  // Left wall corner piers + top/bottom frame surrounding the recessed condenser coil bank
  const sideThick = 0.012
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX0 + sideThick * 0.5, cabY0 + 0.022, cabCz, sideThick, 0.044, cabH - 0.016, NOM_W1, NOM_H))
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX0 + sideThick * 0.5, cabY1 - 0.022, cabCz, sideThick, 0.044, cabH - 0.016, NOM_W1, NOM_H))
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX0 + sideThick * 0.5, cabCy, cabZ0 + 0.028, sideThick, cabD - 0.02, 0.056, NOM_W1, NOM_H))
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX0 + sideThick * 0.5, cabCy, cabZ1 - 0.028, sideThick, cabD - 0.02, 0.056, NOM_W1, NOM_H))
  // Recessed dark blue-grey hydrophilic aluminum coil fins on left end wall
  const leftCoilH = cabH - 0.10
  const leftCoilD = cabD - 0.08
  b.add('ac-coil-fins', kit.coilFins, outwardFaceGeometry(cabX0 + 0.009, cabCy, cabCz, 0.008, leftCoilD, leftCoilH, 'x', -1, 0.65, 0.65))
  // Center vertical louver divider + stamped side louvers (Photos 1 & 2)
  b.add('ac-louver-light', kit.louverLight, boxGeo(cabX0 - 0.002, cabCy, cabCz, 0.014, 0.018, leftCoilH + 0.01))
  const sideLouverCount = high ? 13 : 7
  for (const [ya, yb] of [[cabY0 + 0.046, cabCy - 0.010], [cabCy + 0.010, cabY1 - 0.046]] as const) {
    const ym = (ya + yb) * 0.5
    const spanY = yb - ya
    for (let i = 0; i < sideLouverCount; i++) {
      const lz = cabZ0 + 0.068 + (i / (sideLouverCount - 1)) * (leftCoilH - 0.036)
      b.add('ac-louver-light', kit.louverLight, boxGeo(cabX0 - 0.003, ym, lz, 0.018, spanY, 0.007, 0, -0.48, 0))
    }
  }
  if (high) {
    // Left coil protective wire guard bars (echoing Photo 5)
    for (const wz of [cabZ0 + 0.16, cabCz, cabZ1 - 0.16]) {
      b.add('ac-fan-guard', kit.galvanized, cylGeo(cabX0 - 0.009, cabCy, wz, 0.0026, 0.0026, leftCoilD + 0.01, 'y', 6, true))
    }
  }

  // Rear wall (-y) perimeter frame + exposed condenser coil fin bank + wire guard
  const rearCoilX0 = cabX0 + 0.048
  const rearCoilX1 = cabCx + 0.175
  const rearCoilW = rearCoilX1 - rearCoilX0
  const rearCoilCx = (rearCoilX0 + rearCoilX1) * 0.5
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX0 + 0.024, cabY0 + 0.006, cabCz, 0.048, 0.012, cabH - 0.016, NOM_W1, NOM_H, true))
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry((rearCoilX1 + cabX1) * 0.5, cabY0 + 0.006, cabCz, cabX1 - rearCoilX1, 0.012, cabH - 0.016, NOM_W1, NOM_H, true))
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(rearCoilCx, cabY0 + 0.006, cabZ0 + 0.028, rearCoilW, 0.012, 0.056, NOM_W1, NOM_H, true))
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(rearCoilCx, cabY0 + 0.006, cabZ1 - 0.028, rearCoilW, 0.012, 0.056, NOM_W1, NOM_H, true))
  b.add('ac-coil-fins', kit.coilFins, outwardFaceGeometry(rearCoilCx, cabY0 + 0.008, cabCz, rearCoilW, 0.008, leftCoilH, 'y', -1, 0.72, 0.65))
  if (high) {
    // Rear protective wire mesh grid over condenser coil
    for (let k = 1; k <= 4; k++) {
      const wx = rearCoilX0 + (rearCoilW * k) / 5
      b.add('ac-fan-guard', kit.galvanized, cylGeo(wx, cabY0 - 0.004, cabCz, 0.0026, 0.0026, leftCoilH, 'z', 4, true))
    }
    for (let k = 1; k <= 5; k++) {
      const wz = cabZ0 + 0.056 + (leftCoilH * k) / 6
      b.add('ac-fan-guard', kit.galvanized, cylGeo(rearCoilCx, cabY0 - 0.006, wz, 0.0024, 0.0024, rearCoilW, 'x', 4, true))
    }
  }

  // Right wall (+x) solid formed sheet-metal side panel
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX1 - sideThick * 0.5, cabCy, cabCz, sideThick, cabD - 0.008, cabH - 0.016, NOM_W1, NOM_H, true))

  // ---------------------------------------------------------------------------
  // 5. Circular Venturi fan throat, 3D swept axial fan blades & circular wire grille
  // ---------------------------------------------------------------------------
  const fanSegs = high ? 36 : 16
  // Rolled metallic/enamel Venturi circular bezel rim around the front aperture
  b.add('ac-plates-1x1', kit.panel1x1, frontBellmouthGeometry(fanCx, cabY1, fanCz, fanR, fanSegs))
  if (high) {
    // Crisp stainless inner trim lip catching directional highlights (Photo 1)
    b.add('ac-hardware', kit.chrome, torusFacingPlusY(fanCx, cabY1 + 0.015, fanCz, fanR + 0.004, 0.0038, 10, 40))
    // 6 small perimeter bezel screws around the circular opening (Photo 1)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6
      b.add('ac-hardware', kit.chrome, cylGeo(
        fanCx + Math.cos(a) * (fanR + 0.020),
        cabY1 + 0.003,
        fanCz + Math.sin(a) * (fanR + 0.020),
        0.0042, 0.0042, 0.004, 'y', 6,
      ))
    }
  }

  // Deep recessed circular dark fan throat barrel & rear coil cavity backing
  const throatBackY = cabY0 + 0.042
  b.add('ac-fan-plenum', mats.black, frontInnerThroatGeometry(fanCx, throatBackY, cabY1 - 0.004, fanCz, fanR - 0.006, fanSegs))
  b.add('ac-coil-fins', kit.coilFins, circleFacingPlusY(fanCx, throatBackY + 0.002, fanCz, fanR - 0.005, high ? 32 : 14))

  // Motor hub housing, chrome nose cone nut & 3 radial spider support struts
  const hubY = cabY1 - 0.088
  b.add('ac-core', mats.darkSteel, cylGeo(fanCx, hubY - 0.028, fanCz, 0.058, 0.062, 0.095, 'y', high ? 24 : 10))
  b.add('ac-hardware', kit.chrome, cylGeo(fanCx, hubY + 0.024, fanCz, 0.016, 0.024, 0.016, 'y', high ? 16 : 8))
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.4
    b.add('ac-skid-frame', kit.galvanized, boxGeo(
      fanCx + Math.cos(a) * 0.140,
      hubY - 0.048,
      fanCz + Math.sin(a) * 0.140,
      0.175, 0.010, 0.012, 0, -a, 0,
    ))
  }

  // 3 broad swept, pitched dark charcoal axial fan blades (Photo 1)
  for (let i = 0; i < 3; i++) {
    b.add('ac-fan-blades', kit.fanBlade, compactFanBladeGeometry(fanCx, hubY + 0.006, fanCz, (i * Math.PI * 2) / 3 + 0.45, fanR - 0.012, high))
  }

  // True circular concentric wire safety grille (Photos 1, 3, 4)
  const guardRadii = high
    ? [0.072, 0.092, 0.112, 0.132, 0.152, 0.172, 0.192, 0.212, 0.232]
    : [0.092, 0.140, 0.188, 0.232]
  const ringTubeR = high ? 0.0022 : 0.0028
  const ringRadSegs = high ? 6 : 4
  const ringTubSegs = high ? 36 : 16
  for (const r of guardRadii) {
    b.add('ac-fan-guard', kit.galvanized, torusFacingPlusY(fanCx, domeY(r), fanCz, r, ringTubeR, ringRadSegs, ringTubSegs))
  }

  // Arched radial wire spokes connecting rim to circular center hub cap
  const spokeCount = high ? 8 : 4
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const pts: Array<[number, number, number]> = [
      [fanCx + ca * 0.056, domeY(0.056), fanCz + sa * 0.056],
      [fanCx + ca * 0.118, domeY(0.118), fanCz + sa * 0.118],
      [fanCx + ca * 0.180, domeY(0.180), fanCz + sa * 0.180],
      [fanCx + ca * 0.234, domeY(0.234), fanCz + sa * 0.234],
      [fanCx + ca * 0.244, cabY1 + 0.008, fanCz + sa * 0.244],
    ]
    b.add('ac-fan-guard', kit.galvanized, tubeGeo(pts, 0.0028, high ? 8 : 5, high ? 5 : 3))
  }

  // Smooth circular center hub medallion cap (Photo 1) + 4 chrome rim clips
  const capY = domeY(0) + 0.002
  b.add('ac-plates-1x1', kit.panel1x1, cylGeo(fanCx, capY - 0.003, fanCz, 0.058, 0.062, 0.008, 'y', high ? 32 : 14))
  if (high) {
    b.add('ac-hardware', kit.chrome, torusFacingPlusY(fanCx, capY, fanCz, 0.060, 0.003, 8, 32))
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + Math.PI / 4
      b.add('ac-hardware', kit.chrome, boxGeo(
        fanCx + Math.cos(a) * (fanR + 0.014),
        cabY1 + 0.012,
        fanCz + Math.sin(a) * (fanR + 0.014),
        0.012, 0.012, 0.014, 0, -a, 0,
      ))
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Right-side service panel: carry handle, terminal box, brass flare valves,
  //    insulated refrigerant pipes, copper stubs, PVC drain line & color-coded wires
  // ---------------------------------------------------------------------------
  // Upper-right weatherproof electrical terminal box & recessed carry handle (Photos 3 & 4)
  const termY = cabCy + 0.032
  const termZ = cabZ0 + 0.425
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX1 + 0.015, termY, termZ, 0.032, 0.112, 0.165, NOM_W1, NOM_H))
  // Recessed grip pocket at top of terminal cover (Photo 3)
  b.add('ac-base-rubber', mats.black, boxGeo(cabX1 + 0.029, termY, termZ + 0.052, 0.008, 0.072, 0.030))
  // Safety-yellow high-voltage badge chip + cover screw
  b.add('ac-safety-yellow', mats.psu, boxGeo(cabX1 + 0.032, termY, termZ - 0.035, 0.003, 0.036, 0.026))
  if (high) {
    b.add('ac-hardware', kit.chrome, cylGeo(cabX1 + 0.033, termY - 0.032, termZ - 0.064, 0.004, 0.004, 0.004, 'x', 6))
    // Cable glands under terminal box
    b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.018, termY + 0.018, termZ - 0.088, 0.009, 0.010, 0.016, 'z', 8))
    b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.018, termY - 0.012, termZ - 0.088, 0.007, 0.008, 0.014, 'z', 8))
    b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.018, termY - 0.034, termZ - 0.088, 0.007, 0.008, 0.014, 'z', 8))
  }

  // Lower-right refrigerant service valve manifold plate & twin brass flare valves (Photos 3 & 4)
  const valveY = cabCy + 0.025
  const valveZHi = cabZ0 + 0.190
  const valveZLo = cabZ0 + 0.112
  b.add('ac-skid-frame', kit.galvanized, boxGeo(cabX1 + 0.004, valveY, (valveZHi + valveZLo) * 0.5, 0.010, 0.125, 0.168))
  // Protective partial valve hood shroud on front edge of manifold (Photo 3 & 4)
  b.add('ac-plates-1x1', kit.panel1x1, weldedPlateGeometry(cabX1 + 0.020, valveY + 0.056, (valveZHi + valveZLo) * 0.5, 0.040, 0.014, 0.168, NOM_W1, NOM_H))
  // Twin brass 3-way/2-way service valves with hex flare nuts & copper stubs
  for (const [vz, rPipe, accentMat, accentBucket] of [
    [valveZHi, 0.011, kit.accentRed, 'ac-accent-red'],
    [valveZLo, 0.014, kit.accentBlue, 'ac-accent-blue'],
  ] as const) {
    // Brass valve body + hex flare nut + service port cap
    b.add('ac-brass', kit.brass, boxGeo(cabX1 + 0.022, valveY + 0.008, vz, 0.032, 0.028, 0.028))
    b.add('ac-brass', kit.brass, cylGeo(cabX1 + 0.026, valveY - 0.016, vz, rPipe + 0.006, rPipe + 0.006, 0.022, 'y', 6))
    b.add('ac-copper', kit.copper, cylGeo(cabX1 + 0.026, valveY - 0.034, vz, rPipe, rPipe, 0.022, 'y', high ? 12 : 6))
    // Color-coded high/low pressure valve cap tag
    b.add(accentBucket, accentMat, cylGeo(cabX1 + 0.040, valveY + 0.008, vz, 0.0085, 0.0085, 0.008, 'x', high ? 10 : 6))
    if (high) {
      // Matte-black rubber flare insulation boot
      b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.026, valveY - 0.048, vz, rPipe + 0.004, rPipe + 0.003, 0.016, 'y', 10))
    }
  }

  if (wall) {
    // Wall-mounted line set: twin off-white UV-insulated refrigerant pipes curving cleanly
    // from the brass flare valves back into vertical wall-mounted conduits (Photo 3)!
    addTube('ac-insulation', kit.insulation, [
      [cabX1 + 0.026, valveY - 0.052, valveZHi],
      [cabX1 + 0.056, cabY0 - 0.015, valveZHi - 0.004],
      [cabX1 + 0.058, -0.478, valveZHi + 0.020],
      [cabX1 + 0.058, -0.478, cabZ1 - 0.02],
    ], 0.0125, 22, 10)
    addTube('ac-insulation', kit.insulation, [
      [cabX1 + 0.026, valveY - 0.052, valveZLo],
      [cabX1 + 0.082, cabY0 - 0.018, valveZLo - 0.005],
      [cabX1 + 0.086, -0.478, valveZLo + 0.030],
      [cabX1 + 0.086, -0.478, cabZ1 - 0.02],
    ], 0.0155, 22, 10)

    // Grey PVC condensate drain pipe from lower drip-pan spout running back to wall & across (Photos 2 & 3)
    b.add('ac-base-rubber', mats.black, cylGeo(cabCx + 0.14, cabCy - 0.04, cabZ0 - 0.006, 0.013, 0.011, 0.018, 'z', high ? 10 : 6))
    addTube('ac-conduit', kit.conduit, [
      [cabCx + 0.14, cabCy - 0.04, cabZ0 - 0.012],
      [cabCx + 0.14, cabCy - 0.05, cabZ0 - 0.065],
      [cabCx + 0.16, -0.480, cabZ0 - 0.095],
      [cabX1 + 0.075, -0.480, cabZ0 - 0.115],
    ], 0.010, 18, 8)

    // Heavy matte-black insulated power cable looping from upper terminal box into wall line-set (Photo 3)
    addTube('ac-base-rubber', mats.black, [
      [cabX1 + 0.018, termY + 0.018, termZ - 0.092],
      [cabX1 + 0.044, termY - 0.010, termZ - 0.165],
      [cabX1 + 0.054, cabY0 - 0.020, valveZHi + 0.035],
      [cabX1 + 0.034, -0.484, valveZHi + 0.060],
      [cabX1 + 0.034, -0.484, cabZ1 - 0.04],
    ], 0.0062, 20, 6)

    // Vivid orange & blue control/communication wires strapped neatly along the line-set
    addTube('ac-wire-orange', kit.wireOrange, [
      [cabX1 + 0.018, termY - 0.012, termZ - 0.092],
      [cabX1 + 0.042, termY - 0.036, termZ - 0.175],
      [cabX1 + 0.050, cabY0 - 0.025, valveZHi + 0.018],
      [cabX1 + 0.044, -0.482, valveZHi + 0.040],
      [cabX1 + 0.044, -0.482, cabZ1 - 0.05],
    ], 0.0044, 18, 6)
    if (high) {
      addTube('ac-wire-blue', kit.wireBlue, [
        [cabX1 + 0.018, termY - 0.034, termZ - 0.092],
        [cabX1 + 0.040, termY - 0.055, termZ - 0.190],
        [cabX1 + 0.048, cabY0 - 0.028, valveZHi + 0.004],
        [cabX1 + 0.072, -0.480, valveZHi + 0.025],
        [cabX1 + 0.072, -0.480, cabZ1 - 0.05],
      ], 0.0040, 18, 6)
      // Galvanized wall saddle clamps pinning the vertical pipes & drain line flush against y = -0.500 (Photo 3)
      for (const cz of [cabZ0 + 0.28, cabZ0 + 0.46]) {
        b.add('ac-skid-frame', kit.galvanized, boxGeo(cabX1 + 0.062, -0.494, cz, 0.088, 0.012, 0.016))
        b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.058, -0.478, cz, 0.0155, 0.0155, 0.014, 'z', 8))
        b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.086, -0.478, cz, 0.0185, 0.0185, 0.014, 'z', 8))
      }
      b.add('ac-skid-frame', kit.galvanized, boxGeo(cabX1 - 0.04, -0.493, cabZ0 - 0.105, 0.018, 0.014, 0.034))
    }
  } else {
    // Ground-mounted line set: twin off-white UV-insulated pipes curving from the brass
    // flare valves back toward a compact rear-right junction/conduit stub (Photo 4)!
    addTube('ac-insulation', kit.insulation, [
      [cabX1 + 0.026, valveY - 0.052, valveZHi],
      [cabX1 + 0.058, cabY0 - 0.008, valveZHi - 0.020],
      [cabX1 + 0.056, cabY0 - 0.036, cabZ0 + 0.075],
      [cabX1 - 0.020, cabY0 - 0.036, cabZ0 + 0.055],
    ], 0.0125, 20, 10)
    addTube('ac-insulation', kit.insulation, [
      [cabX1 + 0.026, valveY - 0.052, valveZLo],
      [cabX1 + 0.078, cabY0 - 0.012, valveZLo - 0.025],
      [cabX1 + 0.076, cabY0 - 0.038, cabZ0 + 0.035],
      [cabX1 - 0.020, cabY0 - 0.038, cabZ0 + 0.028],
    ], 0.0155, 20, 10)

    // Short grey PVC condensate drain stub from underside drip pan toward rear plinth
    addTube('ac-conduit', kit.conduit, [
      [cabCx + 0.14, cabCy - 0.04, cabZ0],
      [cabCx + 0.14, cabCy - 0.06, 0.032],
      [cabCx + 0.14, cabY0 - 0.035, 0.024],
    ], 0.0095, 12, 8)

    // Compact rear-right galvanized pipe clamp bracket & weatherproof floor/wall stub
    b.add('ac-skid-frame', kit.galvanized, boxGeo(cabX1 + 0.052, cabY0 - 0.028, cabZ0 + 0.055, 0.014, 0.024, 0.092))

    // Heavy matte-black insulated power cable looping from upper terminal box into rear pipe bundle (Photo 4)
    addTube('ac-base-rubber', mats.black, [
      [cabX1 + 0.018, termY + 0.018, termZ - 0.092],
      [cabX1 + 0.048, termY - 0.012, termZ - 0.195],
      [cabX1 + 0.054, cabY0 - 0.022, cabZ0 + 0.125],
      [cabX1 - 0.015, cabY0 - 0.030, cabZ0 + 0.095],
    ], 0.0062, 18, 6)

    // Vivid orange & blue inverter control wires bundled cleanly alongside
    addTube('ac-wire-orange', kit.wireOrange, [
      [cabX1 + 0.018, termY - 0.012, termZ - 0.092],
      [cabX1 + 0.044, termY - 0.036, termZ - 0.205],
      [cabX1 + 0.050, cabY0 - 0.028, cabZ0 + 0.105],
      [cabX1 - 0.015, cabY0 - 0.034, cabZ0 + 0.080],
    ], 0.0044, 18, 6)
    if (high) {
      addTube('ac-wire-blue', kit.wireBlue, [
        [cabX1 + 0.018, termY - 0.034, termZ - 0.092],
        [cabX1 + 0.040, termY - 0.055, termZ - 0.220],
        [cabX1 + 0.068, cabY0 - 0.032, cabZ0 + 0.065],
        [cabX1 - 0.015, cabY0 - 0.038, cabZ0 + 0.055],
      ], 0.0040, 18, 6)
      // Black rubber collar clamps strapping the twin insulated pipes near rear bend
      b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.024, cabY0 - 0.036, cabZ0 + 0.062, 0.0155, 0.0155, 0.016, 'x', 8))
      b.add('ac-base-rubber', mats.black, cylGeo(cabX1 + 0.024, cabY0 - 0.038, cabZ0 + 0.030, 0.0185, 0.0185, 0.016, 'x', 8))
    }
  }

  b.emit(g)
  return g
}
