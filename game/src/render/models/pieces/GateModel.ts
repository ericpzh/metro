// Turnstile (闸机) housings and opposing retracting filleted rubber leaves —
// 1.50 m × 1.00 m industrial fare gates with true recessed side maintenance hatches,
// physical welded seam gaps, countersunk fasteners, barrel keylocks, IR sensor arrays,
// printed stickers, backlit LCD/QR displays, and 12-city styling.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PieceBuilder, ownedMaterial, slab, plate, prism, placeLocal, drawFence, fencePost } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { gateStyleFor } from '../../../sim/cityStyles.ts'
import {
  gateUsesPrimaryLine,
  primaryStationLineHex,
  resolveGatePalette,
  type GateAccentKind,
} from '../../../sim/concourseEquipmentStyles.ts'
import { gateHasLane, gateRotation, gateSolidFaces } from '../../../sim/gates.ts'
import { noiseBarrierVariant } from '../../../sim/noiseBarriers.ts'
import { rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierCylinderGeometry, tierSegments } from '../tierGeometry.ts'
import {
  GATE_DECAL_CELLS,
  GATE_SCREEN_CELLS,
  applyMetricSteelUvs,
  createFilletedWingGeometry,
  gateAtlasCircle,
  gateAtlasPlane,
  gateMaterialKit,
  type GateMaterialKit,
} from './GateArt.ts'

/* --------------------------------------------------------- dimensions (m) */

/** Cabinet width on the cell's local −x edge; leaves 0.70 m clear lane across the 1.00 m pitch. */
export const GATE_W = 0.30
const GATE_HALF_W = GATE_W / 2 // 0.150 m
/** Brushed stainless chassis length along passage direction (1.50 m overall including end bezels). */
export const GATE_D = 1.46
const GATE_HALF_D = GATE_D / 2 // 0.730 m
const GATE_PLINTH_H = 0.056
const GATE_PLINTH_GAP = 0.006
const GATE_BODY_BASE = GATE_PLINTH_H + GATE_PLINTH_GAP // 0.062 m
const GATE_SHOULDER = 0.770
const GATE_DECK_Z = 1.002
export const GATE_H = 1.020 // classic overall height (includes top central stainless cap)

/** Depth of recessed side maintenance pockets cut into the outer 7 mm stainless skin. */
const SIDE_SKIN_T = 0.007

// Classic reader console slope: 0.170 m horizontal taper over 0.232 m rise (~36.23° off vertical).
const GATE_TAPER_Y = 0.170
const GATE_SHOULDER_TILT = Math.atan(GATE_TAPER_Y / (GATE_DECK_Z - GATE_SHOULDER))
const GATE_DECK_HALF_D = GATE_HALF_D - GATE_TAPER_Y // 0.560 m

// Modern (`gate-new`) vertical & ramp proportions.
const MODERN_BODY_TOP = 0.880
const MODERN_BELT_Z0 = 0.884
const MODERN_BELT_Z1 = 0.930
const MODERN_HOOD_Z0 = 0.934
const MODERN_CROWN_Z = 1.125
const MODERN_CROWN_R = 0.095 // peak z = 1.220 m
const MODERN_RAMP_Y0 = GATE_HALF_D - 0.015 // 0.715 m
const MODERN_RAMP_Y1 = 0.175

// Maintenance hatch, nose-bay & wing pocket openings in (y0, y1, z0, z1).
const OUTER_HATCHES: readonly (readonly [number, number, number, number])[] = [
  [-0.535, -0.020, 0.115, 0.825],
  [0.020, 0.535, 0.115, 0.825],
]
const INNER_HATCHES: readonly (readonly [number, number, number, number])[] = [
  [-0.535, -0.088, 0.115, 0.825],
  [0.088, 0.535, 0.115, 0.825],
]
const NOSE_BAYS: readonly (readonly [number, number, number, number])[] = [
  [-0.680, -0.590, 0.115, 0.750],
  [0.590, 0.680, 0.115, 0.750],
]
const WING_SLOT: readonly [number, number, number, number] = [-0.044, 0.044, 0.390, 0.865]

/** Classic cabinet depth along Y at elevation `z` inside the tapered reader head. */
function gateDepthAt(z: number): number {
  return GATE_D - 2 * (z - GATE_SHOULDER) * Math.tan(GATE_SHOULDER_TILT)
}

/* --------------------------------------------------- geometry primitives */

function mergeClean(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0]!
  const normalized = parts.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2))
    }
    return g
  })
  const merged = mergeGeometries(normalized, false)
  for (const part of parts) part.dispose()
  for (const g of normalized) if (!parts.includes(g)) g.dispose()
  return merged
}

function boxGeo(
  x: number, y: number, z: number,
  sx: number, sy: number, sz: number,
  rotX = 0, rotY = 0, rotZ = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz)
  if (rotX) g.rotateX(rotX)
  if (rotY) g.rotateY(rotY)
  if (rotZ) g.rotateZ(rotZ)
  g.translate(x, y, z)
  return g
}

function cylGeo(
  x: number, y: number, z: number,
  rTop: number, rBot: number, height: number,
  axis: 'x' | 'y' | 'z', segs = 12,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, height, segs)
  if (axis === 'z') g.rotateX(Math.PI / 2)
  else if (axis === 'x') g.rotateZ(Math.PI / 2)
  g.translate(x, y, z)
  return g
}

function roundedRectShape(w: number, d: number, r: number): THREE.Shape {
  const hw = w / 2, hd = d / 2
  const cr = Math.min(r, hw - 1e-4, hd - 1e-4)
  const s = new THREE.Shape()
  s.moveTo(-hw + cr, -hd)
  s.lineTo(hw - cr, -hd); s.quadraticCurveTo(hw, -hd, hw, -hd + cr)
  s.lineTo(hw, hd - cr); s.quadraticCurveTo(hw, hd, hw - cr, hd)
  s.lineTo(-hw + cr, hd); s.quadraticCurveTo(-hw, hd, -hw, hd - cr)
  s.lineTo(-hw, -hd + cr); s.quadraticCurveTo(-hw, -hd, -hw + cr, -hd)
  return s
}

/** Extrude a 2D `(y, zLocal)` silhouette along X into `[xMin, xMax]` with optional rectangular holes. */
function extrudeSideProfile(
  contour: readonly (readonly [number, number])[],
  xMin: number,
  xMax: number,
  holes: readonly (readonly [number, number, number, number])[] = [],
): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(contour[0]![0], contour[0]![1])
  for (let i = 1; i < contour.length; i++) shape.lineTo(contour[i]![0], contour[i]![1])
  shape.closePath()
  for (const [y0, y1, z0, z1] of holes) {
    // Clockwise hole path inside counter-clockwise outer silhouette.
    const hole = new THREE.Path()
    hole.moveTo(y0, z0)
    hole.lineTo(y0, z1)
    hole.lineTo(y1, z1)
    hole.lineTo(y1, z0)
    hole.closePath()
    shape.holes.push(hole)
  }
  const depth = xMax - xMin
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  // Map shape (y, zLocal) and extrusion depth -> gate local (x, y, zLocal).
  g.rotateX(Math.PI / 2)
  g.rotateZ(Math.PI / 2)
  g.computeBoundingBox()
  const bb = g.boundingBox!
  g.translate(xMin - bb.min.x, 0, 0)
  g.computeVertexNormals()
  return g
}

/**
 * Classic brushed SUS304 stainless chassis (`0.300 × 1.460 × 0.940 m`, local z = 0..0.940 above `GATE_BODY_BASE`):
 *  - Recessed structural inner core (`width = 0.286 m`)
 *  - Outer (−x) and inner (+x) continuous 7 mm stainless side skins with real cut-out pockets for
 *    maintenance access hatches, vertical wing slot, and physical 4 mm welded nose-module seam grooves.
 */
function buildClassicChassisGeometry(): THREE.BufferGeometry {
  const yMax = GATE_HALF_D
  const yTop = GATE_DECK_HALF_D
  const h = GATE_DECK_Z - GATE_BODY_BASE
  const hSh = GATE_SHOULDER - GATE_BODY_BASE
  const coreHalf = GATE_HALF_W - SIDE_SKIN_T // 0.143 m

  const fullProfile: readonly (readonly [number, number])[] = [
    [-yMax, 0], [yMax, 0], [yMax, hSh], [yTop, h], [-yTop, h], [-yMax, hSh],
  ]
  if (!isHighDetail()) {
    const geo = extrudeSideProfile(fullProfile, -GATE_HALF_W, GATE_HALF_W)
    applyMetricSteelUvs(geo, 1.55)
    return geo
  }
  const outerHoles = [
    ...OUTER_HATCHES.map(([y0, y1, z0, z1]) => [y0, y1, z0 - GATE_BODY_BASE, z1 - GATE_BODY_BASE] as const),
    ...NOSE_BAYS.map(([y0, y1, z0, z1]) => [y0, y1, z0 - GATE_BODY_BASE, z1 - GATE_BODY_BASE] as const),
  ]
  const innerHoles = [
    ...INNER_HATCHES.map(([y0, y1, z0, z1]) => [y0, y1, z0 - GATE_BODY_BASE, z1 - GATE_BODY_BASE] as const),
    ...NOSE_BAYS.map(([y0, y1, z0, z1]) => [y0, y1, z0 - GATE_BODY_BASE, z1 - GATE_BODY_BASE] as const),
    [WING_SLOT[0], WING_SLOT[1], WING_SLOT[2] - GATE_BODY_BASE, WING_SLOT[3] - GATE_BODY_BASE] as const,
  ]
  // Physical vertical 4 mm welded-seam cutouts separating the bolted front/rear nose cheeks from the center panel,
  // plus recessed upper cooling louver slots and the recessed horizontal shoulder belt pocket.
  const louverSlots: (readonly [number, number, number, number])[] = []
  for (const fy of [-1, 1] as const) {
    const y0 = fy < 0 ? -0.525 : 0.440
    const y1 = fy < 0 ? -0.440 : 0.525
    for (let k = 0; k < 3; k++) {
      const z0 = 0.840 + k * 0.012 - GATE_BODY_BASE
      louverSlots.push([y0, y1, z0, z0 + 0.0046])
    }
  }
  const weldSlots: readonly (readonly [number, number, number, number])[] = [
    [-0.567, -0.562, 0.004, hSh + 0.085],
    [0.562, 0.567, 0.004, hSh + 0.085],
    [-0.545, 0.545, 0.892 - GATE_BODY_BASE, 0.934 - GATE_BODY_BASE],
    ...louverSlots,
  ]

  const parts: THREE.BufferGeometry[] = [
    extrudeSideProfile(fullProfile, -coreHalf, coreHalf),
    extrudeSideProfile(fullProfile, -GATE_HALF_W, -coreHalf, [...outerHoles, ...weldSlots]),
    extrudeSideProfile(fullProfile, coreHalf, GATE_HALF_W, [...innerHoles, ...weldSlots]),
  ]
  const geo = mergeClean(parts)
  applyMetricSteelUvs(geo, 1.55)
  return geo
}

/**
 * Modern brushed SUS304 stainless chassis (`0.300 × 1.460 × 0.818 m`, local z = 0..0.818 above `GATE_BODY_BASE`):
 *  - Rounded vertical end noses (`r = 0.068 m`) at both ends
 *  - Recessed central core + 7 mm continuous brushed stainless side skins with real cut-out pockets
 *    for side maintenance doors, vertical wing slot, and physical 4 mm welded nose-module seam grooves.
 */
function buildModernChassisGeometry(): THREE.BufferGeometry {
  const h = MODERN_BODY_TOP - GATE_BODY_BASE // 0.818 m
  const coreHalf = GATE_HALF_W - SIDE_SKIN_T // 0.143 m
  const r = 0.068
  if (!isHighDetail()) {
    const geo = new THREE.ExtrudeGeometry(roundedRectShape(GATE_W, GATE_D, r), {
      depth: h,
      bevelEnabled: false,
      curveSegments: 4,
    })
    applyMetricSteelUvs(geo, 1.55)
    return geo
  }
  const midHalfY = 0.562 // weld seam sits at y = ±0.562..±0.567

  // Inner full-length rounded structural core (width = 0.286 m, length = 1.460 m).
  const core = new THREE.ExtrudeGeometry(roundedRectShape(coreHalf * 2, GATE_D, r - SIDE_SKIN_T), {
    depth: h,
    bevelEnabled: false,
    curveSegments: 8,
  })

  // Front & rear rounded stainless nose shells (y ∈ [±0.567, ±0.730], full width = 0.300 m).
  const noseShell = (sign: 1 | -1): THREE.BufferGeometry => {
    const hw = GATE_HALF_W
    const yIn = sign * 0.567
    const yOut = sign * GATE_HALF_D
    const shape = new THREE.Shape()
    if (sign > 0) {
      shape.moveTo(-hw, yIn)
      shape.lineTo(hw, yIn)
      shape.lineTo(hw, yOut - r); shape.quadraticCurveTo(hw, yOut, hw - r, yOut)
      shape.lineTo(-hw + r, yOut); shape.quadraticCurveTo(-hw, yOut, -hw, yOut - r)
      shape.closePath()
    } else {
      shape.moveTo(-hw + r, yOut)
      shape.lineTo(hw - r, yOut); shape.quadraticCurveTo(hw, yOut, hw, yOut + r)
      shape.lineTo(hw, yIn)
      shape.lineTo(-hw, yIn)
      shape.lineTo(-hw, yOut + r); shape.quadraticCurveTo(-hw, yOut, -hw + r, yOut)
      shape.closePath()
    }
    return new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 8 })
  }

  // Straight center side skins with real recessed pockets for maintenance hatches & wing slot.
  const midProfile: readonly (readonly [number, number])[] = [
    [-midHalfY, 0], [midHalfY, 0], [midHalfY, h], [-midHalfY, h],
  ]
  const outerHoles = OUTER_HATCHES.map(([y0, y1, z0, z1]) => [y0, y1, z0 - GATE_BODY_BASE, Math.min(h - 0.015, z1 - GATE_BODY_BASE)] as const)
  const innerHoles = [
    ...INNER_HATCHES.map(([y0, y1, z0, z1]) => [y0, y1, z0 - GATE_BODY_BASE, Math.min(h - 0.015, z1 - GATE_BODY_BASE)] as const),
    [WING_SLOT[0], WING_SLOT[1], WING_SLOT[2] - GATE_BODY_BASE, Math.min(h - 0.008, WING_SLOT[3] - GATE_BODY_BASE)] as const,
  ]

  const parts: THREE.BufferGeometry[] = [
    core,
    noseShell(-1),
    noseShell(1),
    extrudeSideProfile(midProfile, -GATE_HALF_W, -coreHalf, outerHoles),
    extrudeSideProfile(midProfile, coreHalf, GATE_HALF_W, innerHoles),
  ]
  const geo = mergeClean(parts)
  applyMetricSteelUvs(geo, 1.55)
  return geo
}

function slopedDecal(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number, y: number, z: number,
  yaw: number,
  tilt = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geometry, mat)
  m.position.set(x, y, z)
  m.rotation.order = 'ZXY'
  m.rotation.set(Math.PI / 2 - tilt, 0, yaw)
  parent.add(m)
  return m
}

/** Add a flush/countersunk circular stainless screw + recessed slot head (proud by 1.4 mm off its seat). */
function pushScrew(
  hardware: THREE.BufferGeometry[],
  seams: THREE.BufferGeometry[],
  x: number, y: number, z: number,
  axis: 'x' | 'y',
  sign: 1 | -1,
  r = 0.0052,
): void {
  const depth = 0.0014
  if (axis === 'x') {
    hardware.push(cylGeo(x + sign * (depth * 0.5), y, z, r, r * 1.04, depth, 'x', 8))
    seams.push(boxGeo(x + sign * (depth + 0.0002), y, z, 0.0004, r * 1.25, 0.0014))
  } else {
    hardware.push(cylGeo(x, y + sign * (depth * 0.5), z, r, r * 1.04, depth, 'y', 8))
    seams.push(boxGeo(x, y + sign * (depth + 0.0002), z, r * 1.25, 0.0004, 0.0014))
  }
}

/** Add a flush brushed-chrome tubular barrel keylock (collar + inner cylinder + dark keyhole slot). */
function pushBarrelLock(
  hardware: THREE.BufferGeometry[],
  seams: THREE.BufferGeometry[],
  x: number, y: number, z: number,
  axis: 'x' | 'y',
  sign: 1 | -1,
  radius = 0.0125,
): void {
  const collarH = 0.0016
  if (axis === 'x') {
    // Seated inside the 2.6 mm recessed hatch door so nothing protrudes past the ±0.150 cabinet plane.
    hardware.push(cylGeo(x + sign * (collarH * 0.5), y, z, radius, radius * 1.04, collarH, 'x', 10))
    seams.push(cylGeo(x + sign * (collarH + 0.0002), y, z, radius * 0.64, radius * 0.64, 0.0005, 'x', 8))
    seams.push(boxGeo(x + sign * (collarH + 0.0006), y, z, 0.0004, 0.0026, radius * 0.85))
  } else {
    const endH = 0.0032
    hardware.push(cylGeo(x, y + sign * (endH * 0.5), z, radius, radius * 1.06, endH, 'y', 10))
    seams.push(cylGeo(x, y + sign * (endH + 0.0003), z, radius * 0.64, radius * 0.64, 0.0007, 'y', 8))
    seams.push(boxGeo(x, y + sign * (endH + 0.0009), z, 0.0026, 0.0005, radius * 0.85))
  }
}

/* ----------------------------------------------------- city hardware accents */

/** Add lightweight photo-verified city trim/LED/terminal accents strictly within the cabinet envelope (`z <= 1.298`). */
function addCityGateAccents(
  g: THREE.Group,
  accent: GateAccentKind,
  cx: number,
  lineHex: string,
  painted: (hex: string, roughness?: number, metalness?: number) => THREE.MeshStandardMaterial,
  unlit: (hex: string) => THREE.MeshBasicMaterial,
  blackMat: THREE.Material,
): void {
  if (accent === 'none') return
  const mark = (mesh: THREE.Mesh, name: string): THREE.Mesh => {
    mesh.name = name
    return mesh
  }
  const addBox = (mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number, name = 'gate-city-accent') =>
    mark(slab(g, mat, x, y, z, w, d, h), name)

  const faceY = GATE_HALF_D // 0.730
  switch (accent) {
    case 'shenzhen-qr-box':
      for (const fy of [-1, 1] as const) {
        addBox(blackMat, cx, fy * (faceY + 0.015), 0.688, 0.128, 0.024, 0.094)
        addBox(unlit('#f8fafc'), cx, fy * (faceY + 0.028), 0.688, 0.084, 0.006, 0.058)
      }
      break
    case 'shenzhen-green-wrap':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#1ea846', 0.42, 0.06), cx, fy * (faceY + 0.006), 0.21, 0.24, 0.010, 0.20)
        addBox(painted('#1ea846', 0.42, 0.06), cx, fy * (faceY + 0.006), 0.70, 0.24, 0.010, 0.26)
        addBox(blackMat, cx, fy * (faceY + 0.016), 0.75, 0.125, 0.020, 0.088)
        addBox(unlit('#f8fafc'), cx, fy * (faceY + 0.027), 0.75, 0.084, 0.006, 0.056)
      }
      break
    case 'shanghai-amber-strip':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#e8ac14', 0.40, 0.06), cx, fy * (faceY + 0.009), 0.56, 0.16, 0.012, 0.048)
        addBox(unlit('#1ef562'), cx, fy * (faceY + 0.008), 0.19, 0.028, 0.012, 0.16, 'gate-city-led')
      }
      break
    case 'shanghai-vertical-led':
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#1ef562'), cx, fy * (faceY + 0.008), 0.20, 0.032, 0.014, 0.20, 'gate-city-led')
        addBox(unlit('#1ef060'), cx, fy * (faceY + 0.008), 0.64, 0.12, 0.014, 0.022, 'gate-city-led')
        addBox(blackMat, cx, fy * (faceY + 0.012), 0.76, 0.115, 0.016, 0.082)
        addBox(unlit('#f0eef0'), cx, fy * (faceY + 0.021), 0.76, 0.074, 0.006, 0.052)
      }
      break
    case 'beijing-yellow-hood':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#f5c216', 0.40, 0.06), cx, fy * (faceY + 0.014), 0.688, 0.170, 0.028, 0.112)
        addBox(blackMat, cx, fy * (faceY + 0.029), 0.688, 0.104, 0.008, 0.064)
      }
      break
    case 'beijing-yellow-stripe':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#f4c826', 0.38, 0.06), cx, fy * (faceY + 0.008), 0.835, 0.26, 0.014, 0.046)
      }
      addBox(unlit('#e8eef4'), cx, 0, 1.228, 0.15, 0.11, 0.016, 'gate-city-led')
      break
    case 'chengdu-sunbird-ring':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#ea8020', 0.42, 0.06), cx, fy * (faceY + 0.011), 0.688, 0.148, 0.018, 0.078)
      }
      break
    case 'chengdu-top-led':
      addBox(unlit('#e4e8ec'), cx, 0, 1.228, 0.18, 0.12, 0.016, 'gate-city-led')
      for (const fy of [-1, 1] as const) {
        addBox(painted('#f5c418', 0.36, 0.08), cx, fy * (faceY + 0.009), 0.73, 0.125, 0.014, 0.12)
        addBox(blackMat, cx, fy * (faceY + 0.017), 0.73, 0.074, 0.006, 0.074)
      }
      break
    case 'chongqing-sky-accent':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#2793d8', 0.38, 0.06), cx, fy * (faceY + 0.011), 0.695, 0.165, 0.018, 0.095)
        addBox(painted('#e2a41e', 0.42, 0.06), cx, fy * (faceY + 0.009), 0.610, 0.125, 0.014, 0.032)
      }
      break
    case 'chongqing-crt-green':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#0fa67e', 0.42, 0.06), cx, fy * (faceY + 0.006), 0.21, 0.24, 0.010, 0.20)
        addBox(painted('#0fa67e', 0.42, 0.06), cx, fy * (faceY + 0.006), 0.69, 0.24, 0.010, 0.24)
        addBox(unlit('#1ee85a'), cx, fy * (faceY + 0.010), 0.835, 0.25, 0.016, 0.034, 'gate-city-led')
      }
      break
    case 'wuhan-yellow-qr':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#e6d624', 0.38, 0.05), cx, fy * (faceY + 0.014), 0.692, 0.158, 0.026, 0.112)
        addBox(unlit('#f8fff0'), cx, fy * (faceY + 0.028), 0.692, 0.100, 0.008, 0.072, 'gate-city-led')
      }
      break
    case 'nanjing-yellow-deck':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#e0cc22', 0.42, 0.05), cx, fy * (faceY + 0.009), 0.70, 0.205, 0.014, 0.13)
        addBox(painted('#1e2e58', 0.35, 0.06), cx, fy * (faceY + 0.016), 0.735, 0.145, 0.008, 0.042)
      }
      break
    case 'tianjin-crimson-band':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#b61e2e', 0.42, 0.06), cx, fy * (faceY + 0.009), 0.56, 0.24, 0.014, 0.066)
      }
      break
    case 'tianjin-cobalt-vermilion':
      addBox(painted('#2a64ad', 0.40, 0.08), cx, 0, 1.228, 0.24, 0.14, 0.022)
      for (const fy of [-1, 1] as const) {
        addBox(painted('#de3128', 0.42, 0.06), cx, fy * (faceY + 0.006), 0.21, 0.24, 0.010, 0.20)
        addBox(painted('#de3128', 0.42, 0.06), cx, fy * (faceY + 0.006), 0.70, 0.24, 0.010, 0.26)
      }
      break
    case 'hangzhou-alipay-wrap':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#108ee9', 0.40, 0.06), cx, fy * (faceY + 0.006), 0.21, 0.24, 0.010, 0.20)
        addBox(painted('#c82e3a', 0.40, 0.06), cx, fy * (faceY + 0.012), 0.688, 0.152, 0.022, 0.098)
      }
      break
    case 'hangzhou-green-pill':
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#24f06a'), cx, fy * (faceY + 0.009), 0.68, 0.155, 0.014, 0.036, 'gate-city-led')
        addBox(unlit('#24f06a'), cx, fy * (faceY + 0.009), 0.23, 0.052, 0.014, 0.052, 'gate-city-led')
      }
      break
    case 'xian-crimson-spine':
      addBox(painted('#d61c1c', 0.40, 0.06), cx, 0, 1.012, 0.072, 0.88, 0.014)
      for (const fy of [-1, 1] as const) {
        addBox(painted('#246b48', 0.42, 0.06), cx, fy * (faceY + 0.010), 0.688, 0.145, 0.016, 0.072)
      }
      break
    case 'xian-facial-tablet':
      addBox(painted('#d0d5da', 0.30, 0.35), cx, 0, 1.254, 0.128, 0.024, 0.084, 'gate-facial-tablet')
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#58b8f2'), cx, fy * 0.014, 1.262, 0.104, 0.006, 0.056, 'gate-facial-screen')
        addBox(painted('#1a68e8', 0.38, 0.06), cx, fy * (faceY + 0.010), 0.73, 0.145, 0.016, 0.092)
      }
      break
    case 'zhengzhou-blue-collar':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#2b5ea8', 0.40, 0.08), cx, fy * (faceY + 0.010), 0.688, 0.165, 0.020, 0.100)
        addBox(painted('#e07828', 0.40, 0.06), cx, fy * (faceY + 0.016), 0.755, 0.115, 0.012, 0.028)
      }
      break
    case 'zhengzhou-facial-tablet':
      addBox(blackMat, cx, 0, 1.254, 0.128, 0.024, 0.082, 'gate-facial-tablet')
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#58b8f2'), cx, fy * 0.014, 1.262, 0.104, 0.006, 0.054, 'gate-facial-screen')
        addBox(painted(lineHex, 0.42, 0.08), cx, fy * (faceY + 0.006), 0.70, 0.24, 0.010, 0.24)
      }
      break
  }
}

/* ----------------------------------------------------- shared detail builder */

/**
 * Add realistic industrial fabrication details strictly within the `x ∈ [-0.500, -0.200]`
 * cabinet envelope (zero protrusion past the cell edge or into the lane):
 *  - Dark recessed backings inside the 7 mm side pockets & 4 mm vertical welded-seam cutouts
 *  - Flush inset brushed-stainless maintenance doors (`1.5 mm` inset, `6 mm` dark perimeter gap)
 *  - Flush chrome barrel cam locks, hinge knuckles & countersunk Phillips screws
 *  - Recessed vertical wing retraction pocket with twin black EPDM rubber wiper gaskets
 *  - 12 infrared anti-pinch optical photocell sensor eyes along the inner passage wall
 *  - Yellow anti-pinch safety caution stickers beside the wing slot & AFC asset nameplate
 */
function addCabinetFabricationDetails(
  g: THREE.Group,
  kit: GateMaterialKit,
  bodyMat: THREE.Material,
  cx: number,
  inner: number,
  modern: boolean,
): void {
  const outer = cx - GATE_HALF_W // -0.500
  const seamParts: THREE.BufferGeometry[] = []
  const hatchParts: THREE.BufferGeometry[] = []
  const hwParts: THREE.BufferGeometry[] = []
  const sensorParts: THREE.BufferGeometry[] = []
  const rubberParts: THREE.BufferGeometry[] = []

  // 1) Recessed dark shadow reveal groove between floor plinth and brushed stainless chassis.
  seamParts.push(boxGeo(cx, 0, GATE_PLINTH_H + GATE_PLINTH_GAP / 2, GATE_W - 0.012, GATE_D - 0.020, GATE_PLINTH_GAP + 0.002))

  // 2) Dark shadow floor inside the physical 4 mm vertical nose-module welded seam gaps (y = ±0.5645).
  const vertSeamTop = modern ? MODERN_BODY_TOP - 0.004 : GATE_SHOULDER + 0.085
  const vertSeamH = vertSeamTop - GATE_BODY_BASE
  const vertSeamZ = GATE_BODY_BASE + vertSeamH / 2
  for (const side of [-1, 1] as const) {
    const pocketBackX = side < 0 ? outer + SIDE_SKIN_T - 0.001 : inner - SIDE_SKIN_T + 0.001
    for (const y of [-0.5645, 0.5645]) {
      seamParts.push(boxGeo(pocketBackX, y, vertSeamZ, 0.002, 0.006, vertSeamH))
    }
    // Horizontal shoulder shadow gap below the upper accent belt.
    if (modern) {
      seamParts.push(boxGeo(cx, 0, MODERN_BODY_TOP + 0.002, GATE_W - 0.008, GATE_D - 0.024, 0.005))
      seamParts.push(boxGeo(cx, 0, MODERN_BELT_Z1 + 0.002, GATE_W - 0.008, GATE_D - 0.024, 0.005))
    } else {
      // Dark recessed floor behind the 7 mm shoulder belt pocket (creates crisp 4 mm top & bottom shadow reveals).
      seamParts.push(boxGeo(pocketBackX, 0, 0.913, 0.0014, 1.090, 0.042))
    }
  }

  // 3) Outer side (−x = −0.500): twin flush recessed maintenance access doors inside the 7 mm pockets.
  const doorFaceOut = outer + 0.0026 // -0.4974 (2.6 mm recessed inside -0.500 so locks/stickers stay strictly >= -0.500!)
  const doorThick = 0.0040
  for (const [y0, y1, z0, z1] of OUTER_HATCHES) {
    const yc = (y0 + y1) / 2
    const d = y1 - y0
    const h = z1 - z0
    const zc = (z0 + z1) / 2
    const lockY = y0 < 0 ? -0.072 : 0.072
    const hingeY = y0 < 0 ? -0.523 : 0.523
    // Dark recessed pocket floor backing (at x = outer + 0.0065).
    seamParts.push(boxGeo(outer + SIDE_SKIN_T - 0.0005, yc, zc, 0.0012, d, h))
    // Flush brushed stainless maintenance door plate (leaves crisp 6 mm dark perimeter shadow gap).
    hatchParts.push(boxGeo(doorFaceOut + doorThick / 2, yc, zc, doorThick, d - 0.012, h - 0.012))
    // Flush chrome barrel cam lock + recessed finger-pull slot.
    pushBarrelLock(hwParts, seamParts, doorFaceOut, lockY, 0.535, 'x', -1, 0.0115)
    seamParts.push(boxGeo(doorFaceOut - 0.0003, lockY, 0.445, 0.0008, 0.014, 0.056))
    // Twin slim stainless hinge barrels seated in the 6 mm outer gap.
    for (const hz of [0.235, 0.705]) {
      hwParts.push(cylGeo(outer + 0.0024, hingeY, hz, 0.0022, 0.0022, 0.038, 'z', 8))
    }
  }

  // 4) Inner passage side (+x = −0.200): recessed wing pocket + EPDM rubber wipers + flanking maint hatches.
  const doorFaceIn = inner - 0.0026 // -0.2026 (2.6 mm recessed inside -0.200!)
  const [slotY0, slotY1, slotZ0, slotZ1] = WING_SLOT
  const slotH = slotZ1 - slotZ0
  const slotZc = (slotZ0 + slotZ1) / 2
  // Deep dark wing retraction pocket cavity backing.
  seamParts.push(boxGeo(inner - SIDE_SKIN_T + 0.0005, 0, slotZc, 0.0014, slotY1 - slotY0, slotH))
  // Twin matte-black EPDM rubber wiper gaskets sealing both edges of the vertical wing slot.
  for (const wy of [-0.031, 0.031]) {
    rubberParts.push(boxGeo(inner - 0.0030, wy, slotZc, 0.0056, 0.020, slotH - 0.006))
  }
  // Flanking inner maintenance access hatches (front & rear of wing pocket).
  for (const [y0, y1, z0, z1] of INNER_HATCHES) {
    const yc = (y0 + y1) / 2
    const d = y1 - y0
    const h = z1 - z0
    const zc = (z0 + z1) / 2
    const lockY = y0 < 0 ? -0.140 : 0.140
    seamParts.push(boxGeo(inner - SIDE_SKIN_T + 0.0005, yc, zc, 0.0012, d, h))
    hatchParts.push(boxGeo(doorFaceIn - doorThick / 2, yc, zc, doorThick, d - 0.012, h - 0.012))
    pushBarrelLock(hwParts, seamParts, doorFaceIn, lockY, 0.535, 'x', 1, 0.0105)
  }

  // 4b) Classic nose cheek recessed panels (host the outer fasteners & end IR sensor eyes inside [-0.500, -0.200]).
  if (!modern) {
    for (const [y0, y1, z0, z1] of NOSE_BAYS) {
      const yc = (y0 + y1) / 2, d = y1 - y0, h = z1 - z0, zc = (z0 + z1) / 2
      seamParts.push(boxGeo(outer + SIDE_SKIN_T - 0.0005, yc, zc, 0.0012, d, h))
      hatchParts.push(boxGeo(doorFaceOut + doorThick / 2, yc, zc, doorThick, d - 0.008, h - 0.008))
      seamParts.push(boxGeo(inner - SIDE_SKIN_T + 0.0005, yc, zc, 0.0012, d, h))
      hatchParts.push(boxGeo(doorFaceIn - doorThick / 2, yc, zc, doorThick, d - 0.008, h - 0.008))
    }
  }

  // 5) Infrared anti-pinch optical photocell sensor array along inner passage wall (2 rows × 6 eyes = 12).
  // Every eye sits proud of its recessed door/bay face yet strictly <= -0.200 (zero protrusion or Z-fighting).
  const irStations = modern ? [-0.460, -0.295, -0.155, 0.155, 0.295, 0.460] : [-0.635, -0.415, -0.165, 0.165, 0.415, 0.635]
  for (const sz of [0.340, 0.675]) {
    for (const sy of irStations) {
      rubberParts.push(cylGeo(doorFaceIn + 0.0010, sy, sz, 0.0112, 0.0120, 0.0020, 'x', 10))
      sensorParts.push(cylGeo(doorFaceIn + 0.0019, sy, sz, 0.0074, 0.0074, 0.0008, 'x', 10))
    }
  }

  // 6) Countersunk stainless screws on recessed side panels, plinth corners, and front/rear service aprons.
  for (const side of [-1, 1] as const) {
    const doorSeat = side < 0 ? doorFaceOut : doorFaceIn
    // Corner screws on the recessed maintenance hatch doors (strictly inside [-0.500, -0.200]).
    const screwYs = side < 0
      ? (modern ? [-0.510, -0.045, 0.045, 0.510] : [-0.635, -0.510, -0.045, 0.045, 0.510, 0.635])
      : (modern ? [-0.510, -0.112, 0.112, 0.510] : [-0.635, -0.510, -0.112, 0.112, 0.510, 0.635])
    for (const sy of screwYs) {
      for (const sz of [0.140, 0.720]) {
        pushScrew(hwParts, seamParts, doorSeat, sy, sz, 'x', side, 0.0048)
      }
    }
    // Lower floor-mounting plinth anchor bolts (plinth is stepped 8 mm inward, so zero overhang).
    for (const sy of [-0.660, 0, 0.660]) {
      pushScrew(hwParts, seamParts, cx + side * (GATE_HALF_W - 0.008), sy, GATE_PLINTH_H * 0.5, 'x', side, 0.0046)
    }
  }

  // 7) Classic-only top longitudinal weld seams, cooling louver slots, and top central stainless dome cap.
  if (!modern) {
    for (const sx of [cx - 0.118, cx + 0.118]) {
      seamParts.push(boxGeo(sx, 0, GATE_DECK_Z + 0.0006, 0.0042, 0.940, 0.0014))
    }
    // Dark recessed cavity backing behind the 3 physical cooling louver slots per end.
    for (const side of [-1, 1] as const) {
      const sx = side < 0 ? outer + SIDE_SKIN_T - 0.0006 : inner - SIDE_SKIN_T + 0.0006
      for (const fy of [-1, 1] as const) {
        seamParts.push(boxGeo(sx, fy * 0.4825, 0.8543, 0.0014, 0.088, 0.032))
      }
    }
    // Small domed brushed-chrome cap boss at top deck center (peaks at exactly GATE_H = 1.020 m).
    hwParts.push(boxGeo(cx, 0, GATE_DECK_Z + 0.003, 0.036, 0.068, 0.006))
    hwParts.push(cylGeo(cx, 0, GATE_DECK_Z + 0.006, 0.012, 0.012, 0.064, 'y', 12))
  }

  // 8) Front & rear lower chrome barrel keylocks + service apron corner screws (both classic & modern).
  for (const fy of [-1, 1] as const) {
    const yApron = fy * GATE_HALF_D
    pushBarrelLock(hwParts, seamParts, cx, yApron, 0.165, 'y', fy, 0.0135)
    for (const sx of [cx - 0.112, cx + 0.112]) {
      pushScrew(hwParts, seamParts, sx, yApron, 0.105, 'y', fy, 0.0048)
      pushScrew(hwParts, seamParts, sx, yApron, 0.245, 'y', fy, 0.0048)
    }
    // Lower front stainless apron weld seam line just above plinth.
    seamParts.push(boxGeo(cx, yApron + fy * 0.0006, 0.268, GATE_W - 0.044, 0.0016, 0.0036))
  }

  const addMerged = (name: string, parts: THREE.BufferGeometry[], mat: THREE.Material, metricUvs = false): THREE.Mesh => {
    const geo = mergeClean(parts)
    if (metricUvs) applyMetricSteelUvs(geo, 1.55)
    const mesh = new THREE.Mesh(geo, mat)
    mesh.name = name
    g.add(mesh)
    return mesh
  }

  addMerged('gate-seams', seamParts, kit.seam)
  addMerged('gate-maint-hatch', hatchParts, bodyMat, true)
  addMerged('gate-hardware', hwParts, kit.chrome)
  addMerged('gate-sensors', sensorParts, kit.sensor)
  addMerged('gate-rubber-gasket', rubberParts, kit.rubberBlack)

  // 9) Inner-wall yellow anti-pinch safety caution stickers (flush on recessed inner hatches, strictly <= -0.200).
  for (const sy of [-0.145, 0.145]) {
    const warn = new THREE.Mesh(gateAtlasPlane(0.062, 0.068, GATE_DECAL_CELLS.pinchWarning), kit.decal)
    warn.name = 'gate-pinch-sticker'
    warn.rotation.set(Math.PI / 2, Math.PI / 2, 0)
    warn.position.set(doorFaceIn + 0.0008, sy, 0.768)
    g.add(warn)
  }

  // 10) Outer-wall industrial AFC equipment rating / serial nameplate sticker (strictly >= -0.500).
  const nameplate = new THREE.Mesh(gateAtlasPlane(0.088, 0.056, GATE_DECAL_CELLS.nameplate), kit.decal)
  nameplate.name = 'gate-spec-sticker'
  nameplate.rotation.set(Math.PI / 2, -Math.PI / 2, 0)
  nameplate.position.set(doorFaceOut - 0.0008, 0.415, 0.178)
  g.add(nameplate)
}

/** Bright 3D walk-through arrow in a one-way turnstile's lane (`in`: `-y → +y`, `out`: `+y → -y`). */
export function buildGateDirectionArrow(dir: 'in' | 'out', mat: THREE.Material): THREE.Group {
  const arrow = new THREE.Group()
  arrow.name = 'preview-direction-arrow'
  const sign = dir === 'out' ? -1 : 1
  const laneX = 0.15
  const arrowZ = 0.92
  const shaft = slab(arrow, mat, laneX, -0.18 * sign, arrowZ, 0.15, 0.54, 0.07)
  shaft.name = 'preview-direction-arrow'
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.38, 4), mat)
  head.name = 'preview-direction-arrow'
  head.position.set(laneX, 0.28 * sign, arrowZ)
  if (sign < 0) head.rotation.z = Math.PI
  arrow.add(head)
  return arrow
}

/* ------------------------------------------------------------------ gate */

// §5.2: the cabinet hugs the cell's −x edge (1.50 m long × 0.30 m wide); the two
// rounded-fillet rubber leaves meet inside its 0.70 m lane across the 1.00 m pitch.
function buildGate(ctx: ModuleContext, mod: Extract<Module, { type: 'gate' }>): THREE.Group {
  const mats = ctx.mats
  const kit = gateMaterialKit(mats)
  const lane = gateHasLane(mod)
  const modern = mod.cfg.variant === 'new'
  const variant = modern ? 'new' : 'old'
  const city = gateStyleFor(ctx.data?.cityStyle)
  const isGuangzhou = city === 'guangzhou'
  const lineHex = primaryStationLineHex(ctx.data)
  const pal = resolveGatePalette(city, variant, lineHex)

  const stdCache = new Map<string, THREE.MeshStandardMaterial>()
  const painted = (hex: string, roughness = 0.44, metalness = 0.06): THREE.MeshStandardMaterial => {
    const key = `${hex}|${roughness}|${metalness}`
    let m = stdCache.get(key)
    if (!m) {
      m = ownedMaterial(
        ctx,
        new THREE.MeshStandardMaterial({
          color: hex,
          roughness,
          metalness,
          envMap: kit.concourseEnv,
          envMapIntensity: 0.45,
        }),
      )
      stdCache.set(key, m)
    }
    return m
  }
  const basicCache = new Map<string, THREE.MeshBasicMaterial>()
  const unlit = (hex: string): THREE.MeshBasicMaterial => {
    let m = basicCache.get(hex)
    if (!m) {
      m = ownedMaterial(ctx, new THREE.MeshBasicMaterial({ color: hex }))
      basicCache.set(hex, m)
    }
    return m
  }

  // Calibrated brushed SUS304 stainless + satin polymer materials (Guangzhou uses kit's named slots for Unity export).
  const bodyMat = isGuangzhou || !pal.bodyHex ? kit.steel : painted(pal.bodyHex, 0.40, 0.08)
  const beltMat = isGuangzhou ? (modern ? kit.blue : kit.navy) : painted(pal.beltHex, 0.44, 0.06)
  const headMat = isGuangzhou
    ? (modern ? kit.steel : kit.navy)
    : (pal.headHex ? painted(pal.headHex, 0.42, 0.06) : kit.steel)
  const capMat = isGuangzhou
    ? (modern ? kit.blue : kit.capDark)
    : painted(pal.capHex, 0.44, 0.08)
  const readerMat = isGuangzhou ? kit.blue : painted(pal.readerHex, 0.40, 0.06)
  const stickerTrimMat = isGuangzhou ? kit.whiteTrim : painted(pal.stickerHex, 0.42, 0.04)

  const g = new THREE.Group()
  const cx = -(0.5 - GATE_W / 2) // -0.350
  const inner = -(0.5 - GATE_W) // -0.200
  const front = GATE_HALF_D // 0.730

  // Base floor-mounting plinth (stepped dark steel flange + floor contact edge).
  if (atLeastBalanced()) {
    if (modern) {
      const pGeo = new THREE.ExtrudeGeometry(roundedRectShape(GATE_W - 0.016, GATE_D - 0.024, 0.060), {
        depth: GATE_PLINTH_H,
        bevelEnabled: false,
        curveSegments: isHighDetail() ? 6 : 3,
      })
      const plinth = new THREE.Mesh(pGeo, mats.darkSteel)
      plinth.position.set(cx, 0, 0)
      plinth.name = 'gate-plinth'
      g.add(plinth)
    } else {
      const plinth = slab(g, mats.darkSteel, cx, 0, GATE_PLINTH_H / 2, GATE_W - 0.016, GATE_D - 0.024, GATE_PLINTH_H)
      plinth.name = 'gate-plinth'
    }
  }

  if (modern) {
    // Modern (`gate-new`): elongated 1.46 m brushed stainless body with rounded vertical corners & recessed pockets.
    const bodyGeo = isLowDetail()
      ? new THREE.BoxGeometry(GATE_W, GATE_D, MODERN_BODY_TOP - GATE_BODY_BASE).translate(0, 0, (MODERN_BODY_TOP - GATE_BODY_BASE) / 2)
      : buildModernChassisGeometry()
    const body = new THREE.Mesh(bodyGeo, bodyMat)
    body.position.set(cx, 0, GATE_BODY_BASE)
    body.name = 'gate-body'
    g.add(body)

    // Continuous rounded horizontal waist accent belt (strictly within GATE_W = 0.300 m).
    const beltGeo = isLowDetail()
      ? new THREE.BoxGeometry(GATE_W, GATE_D - 0.010, MODERN_BELT_Z1 - MODERN_BELT_Z0).translate(0, 0, (MODERN_BELT_Z1 - MODERN_BELT_Z0) / 2)
      : new THREE.ExtrudeGeometry(roundedRectShape(GATE_W, GATE_D - 0.010, 0.068), {
          depth: MODERN_BELT_Z1 - MODERN_BELT_Z0,
          bevelEnabled: false,
          curveSegments: isHighDetail() ? 8 : 4,
        })
    const belt = new THREE.Mesh(beltGeo, beltMat)
    belt.position.set(cx, 0, MODERN_BELT_Z0)
    belt.name = 'gate-belt'
    g.add(belt)

    // Sculpted sloped upper hood + rounded cylindrical brushed crown.
    const hood = prism(g, headMat, GATE_W, -MODERN_RAMP_Y0, MODERN_RAMP_Y0, -MODERN_RAMP_Y1, MODERN_RAMP_Y1, MODERN_HOOD_Z0, MODERN_CROWN_Z)
    applyMetricSteelUvs(hood.geometry, 1.55)
    hood.position.x = cx
    hood.name = 'gate-head'

    const crown = new THREE.Mesh(tierCylinderGeometry(MODERN_CROWN_R, MODERN_CROWN_R, GATE_W * 0.94, 24, 12, 4), headMat)
    crown.rotation.z = Math.PI / 2
    crown.position.set(cx, 0, MODERN_CROWN_Z)
    crown.name = 'gate-head'
    g.add(crown)

    // City-colored cylindrical crown end-caps (strictly inside GATE_W).
    if (atLeastBalanced()) {
      for (const x of [cx - GATE_HALF_W + 0.005, cx + GATE_HALF_W - 0.005]) {
        const end = new THREE.Mesh(tierCylinderGeometry(MODERN_CROWN_R - 0.005, MODERN_CROWN_R - 0.005, 0.008, 24, 12, 4), capMat)
        end.rotation.z = Math.PI / 2
        end.position.set(x, 0, MODERN_CROWN_Z)
        end.name = 'gate-cap'
        g.add(end)
      }
    }
  } else {
    // Classic (`gate`): continuous brushed 304 stainless chamfered chassis (1.46 m × 0.30 m × 1.002 m).
    const bodyGeo = isLowDetail()
      ? new THREE.BoxGeometry(GATE_W, GATE_D, GATE_DECK_Z - GATE_BODY_BASE).translate(0, 0, (GATE_DECK_Z - GATE_BODY_BASE) / 2)
      : buildClassicChassisGeometry()
    const body = new THREE.Mesh(bodyGeo, bodyMat)
    body.position.set(cx, 0, GATE_BODY_BASE)
    body.name = 'gate-body'
    g.add(body)

    // Recessed upper shoulder accent band (2 mm inset inside the 7 mm cheek pocket) + front/rear console collar.
    let beltGeo: THREE.BufferGeometry
    if (isLowDetail()) {
      beltGeo = new THREE.BoxGeometry(GATE_W - 0.004, 1.082, 0.036).translate(0, 0, 0.913)
    } else {
      const beltParts: THREE.BufferGeometry[] = [
        boxGeo(0, 0, 0.913, GATE_W - 0.004, 1.082, 0.034),
      ]
      for (const fy of [-1, 1] as const) {
        beltParts.push(boxGeo(0, fy * (front - 0.017), 0.662, GATE_W - 0.056, 0.042, 0.218))
      }
      beltGeo = mergeClean(beltParts)
    }
    const belt = new THREE.Mesh(beltGeo, beltMat)
    belt.position.set(cx, 0, 0)
    belt.name = 'gate-belt'
    g.add(belt)

    // Molded upper sloped reader cowling nestled cleanly between the 28 mm chamfered stainless cheek rails.
    // Top face sits 1 mm beneath the brushed stainless top deck (1.002 m) so the center spine stays gleaming SUS304
    // while both sloped approach consoles stand 4 mm proud in the city's head colour.
    const head = prism(
      g,
      headMat,
      GATE_W - 0.056, // 0.244 m: leaves gleaming 28 mm stainless cheeks on both sides!
      -(front + 0.004),
      front + 0.004,
      -(GATE_DECK_HALF_D + 0.004),
      GATE_DECK_HALF_D + 0.004,
      GATE_SHOULDER,
      GATE_DECK_Z - 0.001,
    )
    head.position.x = cx
    head.name = 'gate-head'

    // Molded brow trim bezels capping the transition between sloped navy reader heads and brushed stainless top deck.
    if (atLeastBalanced()) {
      const capParts: THREE.BufferGeometry[] = []
      for (const fy of [-1, 1] as const) {
        capParts.push(boxGeo(0, fy * (GATE_DECK_HALF_D - 0.014), GATE_DECK_Z + 0.0035, GATE_W - 0.056, 0.044, 0.007))
      }
      const cap = new THREE.Mesh(mergeClean(capParts), capMat)
      cap.position.set(cx, 0, 0)
      cap.name = 'gate-cap'
      g.add(cap)
    }
  }

  // Industrial fabrication details: welded seams, recessed maint hatches, screws, locks, IR eyes, stickers.
  if (isHighDetail()) addCabinetFabricationDetails(g, kit, bodyMat, cx, inner, modern)

  // Front & rear approach consoles, screens, NFC pads, QR scanners, ticket pockets, and LED indicators.
  const nfcSegs = tierSegments(24, 12, 12)
  const dishSegs = tierSegments(16, 8, 8)
  for (const [fy, yaw] of [
    [-1, 0],
    [1, Math.PI],
  ] as const) {
    const at = (d: number, depth = GATE_D): number => fy * (depth / 2 + d)
    if (atLeastBalanced()) {
      if (modern) {
        const rampDz = MODERN_CROWN_Z - MODERN_HOOD_Z0
        const rampDy = MODERN_RAMP_Y0 - MODERN_RAMP_Y1
        const tilt = Math.atan(rampDy / rampDz)
        const onRamp = (frac: number, standOff: number): [number, number] => {
          const ry = MODERN_RAMP_Y1 + frac * rampDy
          const rz = MODERN_CROWN_Z - frac * rampDz
          return [fy * (ry + standOff * Math.cos(tilt)), rz + standOff * Math.sin(tilt)]
        }

        // Glossy recessed dark fascia deck along the sloped reader ramp.
        const [py, pz] = onRamp(0.50, 0.003)
        const panel = plate(g, kit.bezel, 0.232, 0.515, cx, py, pz, yaw, tilt)
        panel.name = 'gate-bezel'
        panel.renderOrder = 1

        // Backlit passenger LCD screen near top of slope.
        const [ly, lz] = onRamp(0.22, 0.006)
        const lcd = slopedDecal(g, gateAtlasPlane(0.168, 0.105, GATE_SCREEN_CELLS.lcd), kit.screen, cx, ly, lz, yaw, tilt)
        lcd.name = 'gate-lcd'

        // Circular printed NFC "Tap to Ride / 请刷卡" sticker mid-slope.
        const [ny, nz] = onRamp(0.52, 0.0065)
        const nfc = slopedDecal(g, gateAtlasCircle(0.046, nfcSegs, GATE_DECAL_CELLS.nfcPad), kit.decal, cx, ny, nz, yaw, tilt)
        nfc.name = 'reader-sticker'

        // City-colored QR reader surround + backlit optical QR scanner glass on lower slope.
        const [qy, qz] = onRamp(0.77, 0.006)
        const qrFrame = plate(g, readerMat, 0.126, 0.078, cx, qy, qz, yaw, tilt)
        qrFrame.name = 'gate-reader'
        const [qwy, qwz] = onRamp(0.77, 0.0078)
        const qrGlass = slopedDecal(g, gateAtlasPlane(0.094, 0.062, GATE_SCREEN_CELLS.qrWindow), kit.screen, cx, qwy, qwz, yaw, tilt)
        qrGlass.name = 'gate-qr-window'

        // Front ticket-slot trim strip at bottom lip of sloped console.
        const [sy, sz] = onRamp(0.92, 0.006)
        const trim = plate(g, stickerTrimMat, 0.112, 0.028, cx, sy, sz, yaw, tilt)
        trim.name = 'gate-sticker'
        const [slotY, slotZ] = onRamp(0.92, 0.0075)
        const slot = plate(g, kit.seam, 0.076, 0.009, cx, slotY, slotZ, yaw, tilt)
        slot.name = 'gate-ticket-slot'

        // Top crown recessed optical sensor bar.
        const camBar = slopedDecal(g, gateAtlasPlane(0.140, 0.052, GATE_SCREEN_CELLS.sensorBar), kit.screen, cx, fy * 0.122, 1.176, yaw, 28 * Math.PI / 180)
        camBar.name = 'gate-sensor-bar'
      } else {
        // Classic sloped upper reader fascia following `GATE_SHOULDER_TILT`.
        const onSlope = (z: number, offset = 0.005) => fy * (gateDepthAt(z) / 2 + offset)
        const fascia = plate(g, headMat, 0.226, 0.256, cx, onSlope(0.888, 0.0045), 0.888, yaw, GATE_SHOULDER_TILT)
        fascia.name = 'old-reader-fascia'

        // Recessed dark LCD surround + backlit passenger LCD screen (`请出示车票 / Present Ticket`).
        const lcdBezel = plate(g, kit.bezel, 0.184, 0.112, cx, onSlope(0.946, 0.0068), 0.946, yaw, GATE_SHOULDER_TILT)
        lcdBezel.name = 'gate-bezel'
        const lcd = slopedDecal(g, gateAtlasPlane(0.160, 0.094, GATE_SCREEN_CELLS.lcd), kit.screen, cx, onSlope(0.946, 0.0082), 0.946, yaw, GATE_SHOULDER_TILT)
        lcd.name = 'gate-lcd'

        // Printed circular NFC "Tap to Ride / 请刷卡" vinyl sticker flush on the sloped console.
        const sticker = slopedDecal(g, gateAtlasCircle(0.044, nfcSegs, GATE_DECAL_CELLS.nfcPad), kit.decal, cx, onSlope(0.845, 0.0072), 0.845, yaw, GATE_SHOULDER_TILT)
        sticker.name = 'reader-sticker'

        // Brushed-chrome circular single-journey token / coin insertion dish (lower left of slope)
        // + dark QR guide label with downward arrow (lower right of slope, matching ref images 3 & 4).
        const dishZ = 0.795
        const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.022, 0.006, dishSegs), kit.chrome)
        dish.position.set(cx - 0.040 * fy, onSlope(dishZ, 0.0076), dishZ)
        dish.rotation.x = fy > 0 ? GATE_SHOULDER_TILT : Math.PI - GATE_SHOULDER_TILT
        dish.name = 'gate-token-dish'
        g.add(dish)
        const coinSlot = plate(g, kit.seam, 0.0045, 0.026, cx - 0.040 * fy, onSlope(dishZ, 0.0118), dishZ, yaw, GATE_SHOULDER_TILT)
        coinSlot.name = 'gate-token-slot'

        const qrGuide = slopedDecal(g, gateAtlasPlane(0.072, 0.036, GATE_DECAL_CELLS.qrLabel), kit.decal, cx + 0.042 * fy, onSlope(dishZ + 0.002, 0.0074), dishZ + 0.002, yaw, GATE_SHOULDER_TILT)
        qrGuide.name = 'gate-qr-guide'

        // Mint-green top passage chevron sticker strip right behind the sloped console brow (ref image 5).
        const topStrip = new THREE.Mesh(gateAtlasPlane(0.212, 0.068, GATE_DECAL_CELLS.topStrip), kit.decal)
        topStrip.position.set(cx, fy * (GATE_DECK_HALF_D - 0.088), GATE_DECK_Z + 0.0025)
        topStrip.rotation.z = yaw
        topStrip.name = 'gate-top-sticker'
        g.add(topStrip)

        // Recessed square QR code scanner window below the sloped reader.
        const qrBezel = slab(g, kit.bezel, cx, at(0.008), 0.688, 0.118, 0.018, 0.086)
        qrBezel.name = 'gate-bezel'
        const qrTrim = plate(g, readerMat, 0.098, 0.066, cx, at(0.018), 0.688, yaw)
        qrTrim.name = 'gate-reader'
        const qrWindow = slopedDecal(g, gateAtlasPlane(0.078, 0.052, GATE_SCREEN_CELLS.qrWindow), kit.screen, cx, at(0.0195), 0.688, yaw)
        qrWindow.name = 'gate-qr-window'

        // Recessed ticket-return pocket (left) + vertical white `出票口` vinyl badge (right, ref images 2 & 3).
        const pocketFrame = slab(g, kit.bezel, cx - 0.032 * fy, at(0.006), 0.588, 0.082, 0.014, 0.068)
        pocketFrame.name = 'gate-bezel'
        const pocketCavity = plate(g, kit.seam, 0.064, 0.048, cx - 0.032 * fy, at(0.014), 0.588, yaw)
        pocketCavity.name = 'gate-ticket-pocket'
        const ticketBadge = slopedDecal(g, gateAtlasPlane(0.040, 0.074, GATE_DECAL_CELLS.ticketReturn), kit.decal, cx + 0.056 * fy, at(0.0065), 0.588, yaw)
        ticketBadge.name = 'gate-ticket-sticker'
      }
    }

    // Recessed vertical dot-matrix LED approach indicator (green arrow or red cross; outer face at y = ±0.750 m).
    const indZ = modern ? 0.405 : 0.365
    if (atLeastBalanced()) {
      const indBezel = slab(g, kit.bezel, cx, at(0.009), indZ, 0.150, 0.018, 0.212)
      indBezel.name = 'gate-bezel'
    }
    const allowed = lane && (mod.cfg.dir === 'both' || (fy === -1 ? mod.cfg.dir === 'in' : mod.cfg.dir === 'out'))
    const indicator = plate(g, allowed ? (fy === -1 ? mats.gatePanel : mats.gatePanelBack) : mats.gateCross, 0.130, 0.184, cx, at(0.020), indZ, yaw)
    indicator.name = allowed ? 'entry-arrow' : 'no-entry-cross'
    indicator.renderOrder = 3
  }

  if (atLeastBalanced() && !isGuangzhou) addCityGateAccents(g, pal.accent, cx, lineHex, painted, unlit, kit.bezel)

  if (lane) {
    const wings = new THREE.Group()
    wings.name = 'wing'
    g.add(wings)
    g.userData.wing = wings

    // Refreshed wing materials: molded matte elastomer rubber (with subtle micro-pebble grain)
    // for opaque flaps, or polished translucent acrylic/polycarbonate for Chengdu new / Nanjing / Zhengzhou new.
    const translucent = !isGuangzhou && pal.wingOpacity < 0.999
    const leafMat = isGuangzhou
      ? kit.wingGuangzhou
      : ownedMaterial(
          ctx,
          translucent
            ? new THREE.MeshStandardMaterial({
                color: pal.wingHex,
                roughness: 0.14,
                metalness: 0.04,
                transparent: true,
                opacity: pal.wingOpacity,
                depthWrite: false,
                envMap: kit.concourseEnv,
                envMapIntensity: 1.1,
                side: THREE.DoubleSide,
              })
            : new THREE.MeshStandardMaterial({
                color: pal.wingHex,
                map: kit.rubberGrain,
                roughness: 0.80,
                metalness: 0.0,
                envMap: kit.concourseEnv,
                envMapIntensity: 0.34,
                side: THREE.DoubleSide,
              }),
        )

    const fullW = (0.5 - inner) / 2 // 0.350 m
    const w = fullW - 0.006 // 0.344 m
    for (const [edgeX, sign] of [[inner, 1], [0.5, -1]] as const) {
      let geom: THREE.BufferGeometry
      if (isLowDetail()) {
        // Lightweight 2D polygon silhouette for Low detail (preserves live wing retraction).
        const outline = new THREE.Shape([
          new THREE.Vector2(0, -0.215),
          new THREE.Vector2(w * 0.40, -0.215),
          new THREE.Vector2(w, 0.130),
          new THREE.Vector2(0, 0.195),
        ])
        geom = new THREE.ShapeGeometry(outline)
        const flat = geom.getAttribute('position')
        for (let i = 0; i < flat.count; i++) flat.setXYZ(i, sign * (flat.getX(i) - fullW / 2), 0, flat.getY(i))
        geom.computeVertexNormals()
      } else {
        geom = createFilletedWingGeometry(fullW, sign)
      }
      const wing = new THREE.Mesh(geom, leafMat)
      wing.position.z = 0.640
      wings.add(wing)
      wing.name = sign === 1 ? 'left-leaf' : 'right-leaf'
      wing.userData = { fullW, edgeX, sign }
    }
    setGateWing(g, 0)
  } else {
    // Doorless fence machine: carries the glass fence barrier cleanly across its lane half.
    const [ox, oy] = rotateLocal(mod.rot, 1, 0)
    const carried = ctx.data.modules.some((m) => {
      if (m.z !== mod.z || m.x !== mod.x + ox || m.y !== mod.y + oy) return false
      if (m.type === 'fence') return !noiseBarrierVariant(m)
      return m.type === 'gate' && gateSolidFaces(m, -ox, -oy)
    })
    drawFence(
      g,
      mats,
      {
        x0: inner,
        x1: 0.5,
        y0: 0,
        y1: 0,
        capE: !carried,
        capW: false,
        capN: false,
        capS: false,
      },
      false,
    )
    fencePost(g, mats, inner, 0)
  }

  if (ctx.preview && lane && (mod.cfg.dir === 'in' || mod.cfg.dir === 'out')) {
    const arrow = buildGateDirectionArrow(mod.cfg.dir, mats.ledGreen)
    arrow.traverse((part) => {
      if ((part as THREE.Mesh).isMesh) {
        part.userData.previewOpacity = 0.90
        part.userData.previewTint = 0x48e08a
        part.userData.previewBlockedTint = 0xff4b42
      }
    })
    g.add(arrow)
  }

  g.userData.modernReader = modern
  g.userData.gateCityStyle = city
  if (gateUsesPrimaryLine(city, variant)) g.userData.gateLineHex = lineHex
  return g
}

/** §5.2: opposing leaves retract into both sides of the passage. */
export function setGateWing(root: THREE.Object3D, open: number): void {
  const wings = root.userData.wing as THREE.Group | undefined
  if (!wings) return
  const t = Math.max(0, Math.min(1, open))
  for (const leaf of wings.children) {
    const { fullW, edgeX, sign } = leaf.userData
    const width = fullW * (1 - t) + 0.025 * t
    leaf.scale.x = width / fullW
    leaf.position.x = edgeX + sign * width / 2
  }
}

export class GateModel extends PieceBuilder {
  readonly kind = 'gate'
  build(mod: Extract<Module, { type: 'gate' }>): THREE.Group {
    const placed = { ...mod, rot: gateRotation(mod, this.ctx.data.cells) }
    const root = placeLocal(buildGate(this.ctx, placed), placed)
    root.userData.gateRotation = placed.rot
    return root
  }
}
