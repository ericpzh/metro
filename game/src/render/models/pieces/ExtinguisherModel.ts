// Fire-extinguisher cabinet (灭火器箱 / 微型消防站) procedural builder.
// Builds native, un-squished small/medium red steel cabinets with folded sheet-metal
// frames, louvers, barrel hinges, screws, cam-locks and handles, plus the full
// double-glazed 2-cell 微型消防站 stocked with sculpted fire extinguishers, helmets,
// folded turnout suits, boots, coiled canvas hoses, nozzles, respirator boxes,
// fire blankets, LED searchlight, fire axe, safety belt and poles.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PieceBuilder, plate, slab, placeLocalAtEdge } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { extinguisherSpec, extinguisherVariant } from '../../../sim/extinguishers.ts'
import { isHighDetail, isLowDetail } from '../tierGeometry.ts'
import {
  FIRE_ATLAS_CELLS,
  fireAtlasCylinderWrap,
  fireAtlasDisk,
  fireAtlasQuad,
  fireCabinetMaterials,
} from './ExtinguisherArt.ts'

/* ---------------------------------------------------------- geometry helpers */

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

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0]!
  const prepared = parts.map(normalizeForMerge)
  const merged = mergeGeometries(prepared, false)
  for (const part of prepared) part.dispose()
  if (!merged) throw new Error('ExtinguisherModel: failed to merge bucket geometries')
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
  const radial = isHighDetail() ? Math.max(segs, segs <= 6 ? segs : Math.min(28, segs * 2)) : Math.max(5, Math.round(segs * 0.5))
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, radial, 1, openEnded)
  if (axis === 'z') geo.rotateX(Math.PI / 2)
  else if (axis === 'x') geo.rotateZ(Math.PI / 2)
  geo.translate(x, y, z)
  return geo
}

function latheZ(
  x: number, y: number, z: number,
  points: readonly (readonly [number, number])[],
  segs = 14,
): THREE.BufferGeometry {
  const radial = isHighDetail() ? Math.min(32, segs * 2) : Math.max(6, Math.round(segs * 0.5))
  const profile = points.map(([r, pz]) => new THREE.Vector2(r, pz))
  const geo = new THREE.LatheGeometry(profile, radial)
  geo.rotateX(Math.PI / 2)
  geo.translate(x, y, z)
  return geo
}

function tubeGeo(
  points: readonly (readonly [number, number, number])[],
  radius: number,
  tubularSegs: number,
  radialSegs = 8,
): THREE.BufferGeometry {
  const high = isHighDetail()
  const tSegs = high ? Math.round(tubularSegs * 1.5) : Math.max(5, Math.round(tubularSegs * 0.5))
  const rSegs = high ? Math.min(20, radialSegs * 2) : Math.max(4, Math.round(radialSegs * 0.5))
  const curve = new THREE.CatmullRomCurve3(
    points.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
    false,
    'catmullrom',
    0.25,
  )
  return new THREE.TubeGeometry(curve, tSegs, radius, rSegs, false)
}

/** Outward-facing flat quad along `-y` (used for Low-detail front frame faces). */
function frontQuadGeo(x: number, y: number, z: number, w: number, h: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h)
  geo.rotateX(Math.PI / 2)
  geo.translate(x, y, z)
  return geo
}

/** Closed 5-face box (omitting the floor-buried bottom `-z` face) for Low LOD. */
function fiveFaceBoxGeo(x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(sx, sy, sz)
  geo.setIndex(Array.from(geo.index!.array.slice(0, 30)))
  geo.clearGroups()
  geo.translate(x, y, z)
  return geo
}

/** Collects sub-parts into material-grouped meshes for the active independent LOD tier. */
class PartBuckets {
  private readonly map = new Map<string, {
    material: THREE.Material
    parts: THREE.BufferGeometry[]
  }>()

  add(name: string, material: THREE.Material, geo: THREE.BufferGeometry): void {
    let bucket = this.map.get(name)
    if (!bucket) {
      bucket = { material, parts: [] }
      this.map.set(name, bucket)
    }
    bucket.parts.push(geo)
  }

  flush(parent: THREE.Group): Map<string, THREE.Mesh> {
    const out = new Map<string, THREE.Mesh>()
    for (const [name, bucket] of this.map) {
      if (!bucket.parts.length) continue
      const mesh = new THREE.Mesh(mergeParts(bucket.parts), bucket.material)
      mesh.name = name
      parent.add(mesh)
      out.set(name, mesh)
    }
    return out
  }
}

/* -------------------------------------------------------- fabrication details */

/** Machined flange-head hex fastener sitting proud of a cabinet face, with optional dark counterbore shadow ring. */
function addScrew(
  parts: PartBuckets,
  bucket: string,
  mat: THREE.Material,
  x: number, y: number, z: number,
  normal: '-y' | '+y' | '-x' | '+x' | '+z',
  radius = 0.0042,
  protrude = 0.0026,
  shadowMat?: THREE.Material,
): void {
  if (!isHighDetail()) return
  const axis: 'x' | 'y' | 'z' = normal === '-x' || normal === '+x' ? 'x' : normal === '+z' ? 'z' : 'y'
  const sign = normal.startsWith('-') ? -1 : 1
  const d = protrude / 2
  const cx = x + (axis === 'x' ? sign * d : 0)
  const cy = y + (axis === 'y' ? sign * d : 0)
  const cz = z + (axis === 'z' ? sign * d : 0)
  if (shadowMat) {
    const wt = Math.max(0.0007, protrude * 0.28)
    const wd = wt / 2
    parts.add('cabinet-hardware-dark', shadowMat, cylGeo(
      x + (axis === 'x' ? sign * wd : 0),
      y + (axis === 'y' ? sign * wd : 0),
      z + (axis === 'z' ? sign * wd : 0),
      radius * 1.42, radius * 1.42, wt, axis, 6,
    ))
  }
  const rNear = radius * 1.12
  const rFar = radius * 0.84
  const flip = axis === 'x' ? sign > 0 : sign < 0
  const rTop = flip ? rNear : rFar
  const rBot = flip ? rFar : rNear
  parts.add(bucket, mat, cylGeo(cx, cy, cz, rTop, rBot, protrude, axis, 6))
}

/** Exposed cylindrical barrel hinge with leaf plates, pivot pins and screws. */
function addBarrelHinge(
  parts: PartBuckets,
  leafMat: THREE.Material,
  chromeMat: THREE.Material,
  edgeX: number,
  frontY: number,
  z: number,
  sideSign: -1 | 1,
  scale = 1,
): void {
  const high = isHighDetail()
  const h = 0.064 * scale
  const leafW = 0.022 * scale
  const leafT = 0.0032 * scale
  const r = 0.0062 * scale
  const knuckleX = edgeX + sideSign * (r * 0.55)
  const knuckleY = frontY + 0.006 * scale

  // Carcass side leaf + front door leaf
  if (high) {
    parts.add('cabinet-hinge-leaf', leafMat, boxGeo(
      edgeX - sideSign * (leafT / 2), knuckleY + leafW * 0.55, z, leafT, leafW, h * 0.88,
    ))
    parts.add('cabinet-hinge-leaf', leafMat, boxGeo(
      edgeX - sideSign * (leafW * 0.58), frontY - leafT * 0.45, z, leafW, leafT, h * 0.88,
    ))
  }
  // Cylindrical barrel knuckle & chrome pin end-caps
  parts.add('cabinet-hardware-chrome', chromeMat, cylGeo(knuckleX, knuckleY, z, r, r, h, 'z', 8))
  if (high) {
    for (const dz of [-h / 2 - 0.002 * scale, h / 2 + 0.002 * scale]) {
      parts.add('cabinet-hardware-chrome', chromeMat, cylGeo(knuckleX, knuckleY, z + dz, r * 0.65, r * 0.65, 0.004 * scale, 'z', 8))
    }
    // Screws on front door leaf
    for (const dz of [-h * 0.27, h * 0.27]) {
      addScrew(parts, 'cabinet-hardware-chrome', chromeMat,
        edgeX - sideSign * (leafW * 0.62), frontY - leafT, z + dz, '-y', 0.0032 * scale, 0.0022 * scale)
    }
  }
}

/** Stamped horizontal side ventilation louver bank (dark vent well + tilted blades). */
function addSideLouvers(
  parts: PartBuckets,
  bladeMat: THREE.Material,
  slotMat: THREE.Material,
  wallX: number,
  sideSign: -1 | 1,
  yCenter: number,
  zCenter: number,
  slotLenY: number,
  count: number,
  pitch: number,
): void {
  const high = isHighDetail()
  const totalH = (count - 1) * pitch + pitch * 0.9
  parts.add('cabinet-louver-slot', slotMat, boxGeo(
    wallX + sideSign * 0.0008, yCenter, zCenter, 0.0024, slotLenY, totalH,
  ))
  for (let i = 0; i < count; i++) {
    if (!high && i % 2 === 1) continue
    const lz = zCenter + (i - (count - 1) / 2) * pitch
    parts.add('cabinet-louver-blade', bladeMat, boxGeo(
      wallX + sideSign * 0.0032, yCenter, lz, 0.0055, slotLenY + 0.004, pitch * 0.54,
      0, sideSign * -0.38, 0,
    ))
  }
}

/* ------------------------------------------- small & medium steel cabinets */

/**
 * Red sheet-steel fire-extinguisher cabinet (灭火器箱) built natively at its true
 * size (`standard` 0.60 × 0.38 × 0.80 m or `compact` 0.50 × 0.35 × 0.50 m) so
 * sheet thickness, screws, hinges, louvers, handles and lettering never stretch.
 */
function buildSteelCabinet(mats: ModelMaterials, compact: boolean): THREE.Group {
  const g = new THREE.Group()
  const high = isHighDetail()
  const low = isLowDetail()
  const kit = fireCabinetMaterials(mats)
  const spec = extinguisherSpec(compact ? 'compact' : 'standard')

  const h = spec.height
  const lidW = spec.width
  const lidD = compact ? 0.336 : 0.368
  const lidH = compact ? 0.036 : 0.042
  const bodyW = compact ? 0.460 : 0.556
  const bodyD = compact ? 0.304 : 0.334
  const legH = compact ? 0.056 : 0.112
  const legSize = compact ? 0.028 : 0.036
  const baseH = compact ? 0.026 : 0.036

  const bodyZ0 = legH + baseH
  const bodyZ1 = h - lidH
  const bodyH = bodyZ1 - bodyZ0
  const bodyZc = (bodyZ0 + bodyZ1) / 2

  const doorThick = compact ? 0.018 : 0.020
  const doorFrontY = -bodyD / 2 - doorThick
  const labelY = doorFrontY - 0.0022
  const labelW = compact ? 0.416 : 0.512
  const labelH = compact ? 0.352 : 0.576
  const labelZc = compact ? 0.275 : 0.456
  const labelMat = compact ? kit.compactLabels : mats.fireLabels

  if (low) {
    // Low detail: one closed 5-face red box + the front lettering quad (12 tris total).
    const body = new THREE.Mesh(fiveFaceBoxGeo(0, -0.007, h / 2 - bodyZc, lidW, lidD, h), mats.exitRed)
    body.position.set(0, 0.007, bodyZc)
    body.name = 'cabinet-carcass'
    g.add(body)
    const label = plate(g, labelMat, labelW, labelH, 0, labelY, labelZc, 0)
    label.name = 'cabinet-label'
    return g
  }

  // 1) Four corner legs (kept as 4 distinct floor-touching corner meshes).
  const legInsetX = bodyW / 2 - (compact ? 0.042 : 0.050)
  const legInsetY = bodyD / 2 - (compact ? 0.042 : 0.050)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const lx = sx * legInsetX
      const ly = sy * legInsetY
      const leg = slab(g, mats.exitRed, lx, ly, legH / 2, legSize, legSize, legH)
      leg.name = 'cabinet-leg'
    }
  }

  // 2) Dark steel undercarriage frame.
  const base = slab(g, mats.darkSteel, 0, 0, legH + baseH / 2, bodyW + 0.004, bodyD + 0.004, baseH)
  base.name = 'cabinet-base'

  // 3) Main red sheet-steel carcass + dark shadow recess behind the split doors.
  const body = slab(g, mats.exitRed, 0, 0.007, bodyZc, bodyW, bodyD - 0.014, bodyH)
  body.name = 'cabinet-carcass'
  const recess = slab(g, mats.black, 0, -bodyD / 2 + 0.006, bodyZc, bodyW - 0.026, 0.014, bodyH - 0.022)
  recess.name = 'cabinet-door-recess'

  // 4) Split upper & lower doors with a crisp horizontal shadow groove.
  const grooveH = compact ? 0.010 : 0.013
  const doorMarginZ = compact ? 0.008 : 0.010
  const doorW = bodyW - (compact ? 0.024 : 0.030)
  const upperRatio = compact ? 0.505 : 0.470
  const usableDoorH = bodyH - 2 * doorMarginZ - grooveH
  const upperH = usableDoorH * upperRatio
  const lowerH = usableDoorH - upperH
  const upperZc = bodyZ1 - doorMarginZ - upperH / 2
  const lowerZc = bodyZ0 + doorMarginZ + lowerH / 2
  const grooveZc = lowerZc + lowerH / 2 + grooveH / 2
  const doorYc = -bodyD / 2 - doorThick / 2

  const upperDoor = slab(g, mats.exitRed, 0, doorYc, upperZc, doorW, doorThick, upperH)
  upperDoor.name = 'cabinet-door-upper'

  const lowerDoor = slab(g, mats.exitRed, 0, doorYc, lowerZc, doorW, doorThick, lowerH)
  lowerDoor.name = 'cabinet-door-lower'

  // 5) Overhanging folded top lid (reaches exact `z = h`, symmetric `[-lidW/2, +lidW/2]`).
  const lid = slab(g, mats.exitRed, 0, 0, h - lidH / 2, lidW, lidD, lidH)
  lid.name = 'cabinet-lid'

  // 6) Recessed side lift-handle on +x side (tucked cleanly under the lid overhang).
  const handleZ = upperZc
  const handleWellW = compact ? 0.008 : 0.010
  const handleWellY = compact ? 0.115 : 0.145
  const handleWellH = compact ? 0.052 : 0.064
  const well = slab(g, mats.black, bodyW / 2 + handleWellW / 2 - 0.001, 0.01, handleZ, handleWellW, handleWellY, handleWellH)
  well.name = 'cabinet-side-handle-well'

  const grip = slab(g, mats.steel, bodyW / 2 + 0.011, 0.01, handleZ, 0.014, handleWellY - 0.032, 0.015)
  grip.name = 'cabinet-side-handle-grip'

  // 7) Built-in frame fabrication details (merged by material for crisp draw-call budget).
  const parts = new PartBuckets()
  const s = compact ? 0.8 : 1.0

  if (high) {
    // Rubber foot collars (raised 1 mm off floor so only the 4 corner legs touch z = 0)
    // plus welded top gusset flanges & hex mounting bolts on each leg.
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const lx = sx * legInsetX
        const ly = sy * legInsetY
        parts.add('cabinet-rubber-trim', kit.rubber, boxGeo(lx, ly, 0.006, legSize + 0.008, legSize + 0.008, 0.010))
        parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(lx, ly, legH - 0.005, legSize + 0.014, legSize + 0.014, 0.010))
        addScrew(parts, 'cabinet-hardware-chrome', kit.chrome,
          lx, ly + sy * (legSize / 2), legH - 0.005, sy < 0 ? '-y' : '+y', 0.0032 * s, 0.002)
        addScrew(parts, 'cabinet-hardware-chrome', kit.chrome,
          lx + sx * (legSize / 2), ly, legH - 0.005, sx < 0 ? '-x' : '+x', 0.0032 * s, 0.002)
      }
    }

    // Undercarriage front/side trim flange & rivets
    parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(0, 0, legH + 0.005, bodyW + 0.012, bodyD + 0.012, 0.010))
    for (const fx of [-bodyW * 0.36, 0, bodyW * 0.36]) {
      addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, fx, -bodyD / 2 - 0.002, legH + baseH * 0.55, '-y', 0.0032 * s, 0.0022)
    }

    // Folded hemmed top lid crown + drip lip + side corner rivets
    parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(0, 0, h - lidH + 0.004, lidW + 0.000, lidD + 0.000, 0.008))
    parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(0, 0, h - 0.003, lidW - 0.022, lidD - 0.022, 0.006))
    for (const sx of [-1, 1]) {
      for (const sy of [-lidD * 0.34, lidD * 0.34]) {
        addScrew(parts, 'cabinet-hardware-chrome', kit.chrome,
          sx * (lidW / 2 - 0.001), sy, h - lidH * 0.52, sx < 0 ? '-x' : '+x', 0.003 * s, 0.001)
      }
    }

    // Door perimeter folded bevel strips + corner assembly screws
    for (const [zc, dh] of [[upperZc, upperH], [lowerZc, lowerH]] as const) {
      const bw = 0.011 * s
      const bt = 0.003
      const by = doorFrontY + 0.001
      parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(0, by, zc + dh / 2 - bw / 2, doorW - 0.006, bt, bw))
      parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(0, by, zc - dh / 2 + bw / 2, doorW - 0.006, bt, bw))
      for (const sx of [-1, 1]) {
        parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(sx * (doorW / 2 - bw / 2), by, zc, bw, bt, dh - 2 * bw))
      }
      // Corner screws tucked cleanly inside the door perimeter corners (with subtle dark washer ring)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addScrew(parts, 'cabinet-hardware-chrome', kit.chrome,
            sx * (doorW / 2 - 0.016 * s), doorFrontY, zc + sz * (dh / 2 - 0.016 * s), '-y', 0.0034 * s, 0.0018, mats.darkSteel)
        }
      }
    }
  }

  // Four exposed barrel hinges on the -x door edge (2 per door leaf)
  const hingeZs = [
    upperZc + upperH * 0.30,
    upperZc - upperH * 0.30,
    lowerZc + lowerH * 0.30,
    lowerZc - lowerH * 0.30,
  ]
  for (const hz of hingeZs) {
    addBarrelHinge(parts, kit.doorTrimRed, kit.chrome, -doorW / 2, doorFrontY + 0.003, hz, -1, 0.72 * s)
  }

  // Right-edge cam-lock cylinder on the upper door + recessed brushed pull-lip in the horizontal groove
  const lockX = doorW / 2 - 0.032 * s
  const lockZ = upperZc - upperH * 0.16
  parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(lockX, doorFrontY - 0.0008, lockZ, 0.011 * s, 0.012 * s, 0.0022, 'y', 12))
  if (high) parts.add('cabinet-hardware-dark', mats.black, boxGeo(lockX, doorFrontY - 0.0019, lockZ, 0.0022 * s, 0.0012, 0.009 * s))
  parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(0, doorFrontY + 0.005, grooveZc, doorW * 0.24, 0.006, grooveH * 0.56))

  if (high) {
    // Side lift-handle satin bezel & 4 corner mounting screws on +x
    parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(bodyW / 2 + 0.0015, 0.01, handleZ, 0.003, handleWellY + 0.022, handleWellH + 0.020))
    for (const dy of [-1, 1]) {
      for (const dz of [-1, 1]) {
        addScrew(parts, 'cabinet-hardware-chrome', kit.chrome,
          bodyW / 2 + 0.003, 0.01 + dy * (handleWellY / 2 + 0.004), handleZ + dz * (handleWellH / 2 + 0.004),
          '+x', 0.0028 * s, 0.002)
      }
    }
  }

  // Side ventilation louver banks on both left (-x) and right (+x) carcass walls
  const louverCount = compact ? 4 : 5
  const louverPitch = compact ? 0.017 : 0.021
  const louverZ = lowerZc + (compact ? 0.01 : 0.03)
  for (const side of [-1, 1] as const) {
    addSideLouvers(parts, kit.doorTrimRed, mats.darkSteel, side * (bodyW / 2), side, 0.01, louverZ, bodyD * 0.48, louverCount, louverPitch)
  }

  if (high) {
    // Rear vertical stiffening ribs & wall-anchor keyhole brackets on +y back face
    for (const rx of [-bodyW * 0.30, bodyW * 0.30]) {
      parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(rx, bodyD / 2 + 0.003, bodyZc, 0.018 * s, 0.006, bodyH * 0.84))
      addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, rx, bodyD / 2 + 0.006, bodyZ1 - 0.04, '+y', 0.0034 * s, 0.002)
      addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, rx, bodyD / 2 + 0.006, bodyZ0 + 0.04, '+y', 0.0034 * s, 0.002)
    }
  }

  parts.flush(g)

  // 8) Aspect-matched white front lettering plate (un-squished for both medium & compact).
  const label = plate(g, labelMat, labelW, labelH, 0, labelY, labelZc, 0)
  label.name = 'cabinet-label'
  return g
}

/* ------------------------------------------- internal fire-station gear */

/**
 * Detailed ABC dry-powder fire extinguisher (干粉灭火器): rubber base skirt,
 * smooth domed LatheGeometry steel cylinder, wrapped curved instruction label,
 * brass valve & hex nut, forward-facing analog pressure gauge, twin squeeze
 * levers, yellow safety pull-pin, hose clip, curved TubeGeometry hose & nozzle.
 */
function addDryPowderExtinguisher(
  parts: PartBuckets,
  mats: ModelMaterials,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
  scale = 1,
): void {
  const R = 0.076 * scale
  const tankBot = 0.030 * scale
  const shoulderZ = 0.370 * scale
  const neckTop = 0.445 * scale

  // Rubber bottom protective skirt
  parts.add('cabinet-gear-rubber', kit.rubber, latheZ(x, y, baseZ, [
    [0.001, 0],
    [R * 1.03, 0],
    [R * 1.04, tankBot],
    [R * 0.96, tankBot + 0.006 * scale],
  ], 14))

  // Pressurized steel tank with rolled weld seam, smooth domed shoulder & neck collar
  parts.add('cabinet-extinguishers', mats.exitRed, latheZ(x, y, baseZ, [
    [R * 0.97, tankBot],
    [R, tankBot + 0.012 * scale],
    [R, shoulderZ],
    [R * 0.94, shoulderZ + 0.022 * scale],
    [R * 0.78, shoulderZ + 0.044 * scale],
    [R * 0.52, shoulderZ + 0.058 * scale],
    [R * 0.31, neckTop - 0.010 * scale],
    [R * 0.31, neckTop],
    [R * 0.24, neckTop],
  ], 14))

  const high = isHighDetail()
  // Curved wrap-around printed ABC instruction label hugging the cylinder front
  parts.add('cabinet-gear-atlas', kit.gearAtlas, fireAtlasCylinderWrap(
    x, y, baseZ + (tankBot + shoulderZ) * 0.50,
    R + 0.0018, (shoulderZ - tankBot) * 0.66, 1.75, FIRE_ATLAS_CELLS.abcLabel, high ? 8 : 4,
  ))

  // Machined brass hex neck nut & valve head body
  parts.add('cabinet-hardware-brass', kit.brass, cylGeo(x, y, baseZ + neckTop + 0.010 * scale, R * 0.30, R * 0.30, 0.020 * scale, 'z', 6))
  parts.add('cabinet-hardware-brass', kit.brass, cylGeo(x, y, baseZ + neckTop + 0.036 * scale, R * 0.24, R * 0.26, 0.036 * scale, 'z', 8))
  // Valve side discharge fitting (+x side)
  if (high) parts.add('cabinet-hardware-brass', kit.brass, cylGeo(x + R * 0.34, y, baseZ + neckTop + 0.034 * scale, 0.011 * scale, 0.012 * scale, 0.026 * scale, 'x', 6))

  // Forward-facing analog pressure gauge (chrome bezel + UV pressure dial facing -y)
  if (high) {
    const gaugeY = y - R * 0.34
    const gaugeZ = baseZ + neckTop + 0.036 * scale
    parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(x, gaugeY + 0.005 * scale, gaugeZ, 0.016 * scale, 0.017 * scale, 0.013 * scale, 'y', 10))
    parts.add('cabinet-gear-atlas', kit.gearAtlas, fireAtlasDisk(x, gaugeY - 0.002 * scale, gaugeZ, 0.014 * scale, FIRE_ATLAS_CELLS.pressureGauge, 10))
  }

  // Twin stamped dark-steel squeeze levers (lower horizontal carry handle + upper trigger pivoting at the valve head and angling upward to the left)
  const leverZ = baseZ + neckTop + 0.048 * scale
  parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(x - 0.044 * scale, y, leverZ, 0.088 * scale, 0.020 * scale, 0.009 * scale, 0, 0.04, 0))
  parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(x - 0.042 * scale, y, leverZ + 0.022 * scale, 0.094 * scale, 0.018 * scale, 0.009 * scale, 0, 0.28, 0))
  if (high) {
    // Valve pivot yoke & chrome hinge rivet
    parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(x + 0.002 * scale, y, leverZ + 0.005 * scale, 0.020 * scale, 0.022 * scale, 0.018 * scale))
    parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(x + 0.004 * scale, y, leverZ + 0.008 * scale, 0.0045 * scale, 0.0045 * scale, 0.025 * scale, 'y', 6))

    // Safety pull-pin ring & yellow tamper seal on -x valve side
    parts.add('cabinet-gear-yellow', kit.reflectiveYellow, cylGeo(x - 0.028 * scale, y - 0.012 * scale, leverZ + 0.010 * scale, 0.011 * scale, 0.011 * scale, 0.004 * scale, 'y', 8))
    parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(x - 0.010 * scale, y - 0.012 * scale, leverZ + 0.010 * scale, 0.003 * scale, 0.003 * scale, 0.024 * scale, 'x', 6))

    // Hose retaining strap around bottle waist
    parts.add('cabinet-gear-rubber', kit.rubber, cylGeo(x, y, baseZ + 0.145 * scale, R + 0.004, R + 0.004, 0.018 * scale, 'z', 14, true))
  }
  // Curved black rubber discharge hose + tapered nozzle
  const hx = x + R + 0.016 * scale
  parts.add('cabinet-gear-rubber', kit.rubber, tubeGeo([
    [x + R * 0.42, y, baseZ + neckTop + 0.034 * scale],
    [x + R * 0.96, y - 0.010 * scale, baseZ + neckTop + 0.016 * scale],
    [hx + 0.010 * scale, y - 0.018 * scale, baseZ + 0.340 * scale],
    [hx + 0.006 * scale, y - 0.014 * scale, baseZ + 0.195 * scale],
    [hx - 0.002 * scale, y - 0.008 * scale, baseZ + 0.095 * scale],
  ], 0.0105 * scale, 10, 6))
  // Discharge nozzle & brass ferrule
  if (high) parts.add('cabinet-hardware-brass', kit.brass, cylGeo(hx - 0.002 * scale, y - 0.008 * scale, baseZ + 0.095 * scale, 0.012 * scale, 0.012 * scale, 0.016 * scale, 'z', 6))
  parts.add('cabinet-gear-rubber', kit.rubber, cylGeo(hx - 0.002 * scale, y - 0.008 * scale, baseZ + 0.068 * scale, 0.012 * scale, 0.016 * scale, 0.044 * scale, 'z', 8))
}

/**
 * Detailed CO2 fire extinguisher (二氧化碳灭火器): taller seamless cylinder,
 * brass valve, curved high-pressure hose and iconic flared black CO2 snow horn.
 */
function addCo2Extinguisher(
  parts: PartBuckets,
  mats: ModelMaterials,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  const R = 0.064
  const shoulderZ = 0.425
  const neckTop = 0.505

  // Seamless rounded-base steel CO2 tank
  parts.add('cabinet-extinguishers', mats.exitRed, latheZ(x, y, baseZ, [
    [0.001, 0],
    [R * 0.90, 0],
    [R, 0.016],
    [R, shoulderZ],
    [R * 0.92, shoulderZ + 0.024],
    [R * 0.72, shoulderZ + 0.046],
    [R * 0.42, shoulderZ + 0.064],
    [R * 0.28, neckTop],
    [R * 0.22, neckTop],
  ], 14))

  // Curved CO2 cylinder label
  parts.add('cabinet-gear-atlas', kit.gearAtlas, fireAtlasCylinderWrap(
    x, y, baseZ + 0.23, R + 0.0018, 0.24, 1.75, FIRE_ATLAS_CELLS.co2Label, isHighDetail() ? 8 : 4,
  ))

  // Brass valve & twin squeeze levers (upper trigger pivoted at valve head, angling up-left)
  parts.add('cabinet-hardware-brass', kit.brass, cylGeo(x, y, baseZ + neckTop + 0.012, 0.019, 0.020, 0.024, 'z', 6))
  parts.add('cabinet-hardware-brass', kit.brass, cylGeo(x, y, baseZ + neckTop + 0.038, 0.016, 0.017, 0.034, 'z', 8))
  parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(x - 0.038, y, baseZ + neckTop + 0.046, 0.076, 0.018, 0.009, 0, 0.04, 0))
  parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(x - 0.036, y, baseZ + neckTop + 0.066, 0.082, 0.016, 0.009, 0, 0.28, 0))
  parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(x + 0.002, y, baseZ + neckTop + 0.051, 0.018, 0.020, 0.016))
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, cylGeo(x - 0.022, y - 0.012, baseZ + neckTop + 0.056, 0.010, 0.010, 0.004, 'y', 8))

  // High-pressure hose sweeping to the flared black CO2 conical horn (喇叭筒)
  const hornX = x + R + 0.020
  const hornY = y - 0.022
  parts.add('cabinet-gear-rubber', kit.rubber, tubeGeo([
    [x + 0.024, y, baseZ + neckTop + 0.036],
    [x + R + 0.008, y - 0.010, baseZ + neckTop + 0.014],
    [hornX + 0.012, hornY, baseZ + 0.395],
    [hornX, hornY, baseZ + 0.310],
  ], 0.0085, 8, 6))
  // Insulated grip + conical discharge horn
  parts.add('cabinet-gear-rubber', kit.rubber, latheZ(hornX, hornY, baseZ + 0.145, [
    [0.032, 0],
    [0.035, 0.008],
    [0.026, 0.065],
    [0.016, 0.125],
    [0.013, 0.168],
  ], 12))
}

/** Sculpted black vulcanized firefighter boot (消防靴) with yellow sole, toe & collar. */
function addFireBoot(
  parts: PartBuckets,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  const shaftH = 0.335
  // Safety yellow treaded sole & heel
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, boxGeo(x, y - 0.038, baseZ + 0.013, 0.098, 0.215, 0.026))
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, cylGeo(x, y - 0.142, baseZ + 0.013, 0.049, 0.049, 0.026, 'z', 10))
  // Yellow steel-toe bumper cap
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, cylGeo(x, y - 0.136, baseZ + 0.042, 0.044, 0.049, 0.038, 'z', 10))
  // Sculpted black rubber foot vamp & instep
  parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(x, y - 0.042, baseZ + 0.052, 0.094, 0.180, 0.056))
  parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(x, y - 0.064, baseZ + 0.088, 0.084, 0.105, 0.042, -0.34, 0, 0))
  // Contoured boot shaft (slightly tapered oval/cylindrical rubber leg)
  parts.add('cabinet-gear-rubber', kit.rubber, latheZ(x, y + 0.014, baseZ + 0.068, [
    [0.047, 0],
    [0.044, 0.065],
    [0.050, 0.175],
    [0.055, shaftH - 0.090],
    [0.056, shaftH - 0.068],
  ], 10))
  // Bright safety-yellow high-vis top cuff ring + dark hollow boot interior
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, cylGeo(x, y + 0.014, baseZ + shaftH - 0.016, 0.058, 0.057, 0.032, 'z', 10))
  parts.add('cabinet-hardware-dark', kit.visorDark, cylGeo(x, y + 0.014, baseZ + shaftH - 0.002, 0.046, 0.046, 0.008, 'z', 10))
  // Subtle yellow rear heel pull-stripe
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, boxGeo(x, y + 0.070, baseZ + 0.170, 0.014, 0.006, 0.140))
}

/** Folded orange-red turnout suit stack (消防上衣 & 消防裤) with reflective stripes. */
function addFoldedTurnoutSuit(
  parts: PartBuckets,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
  width = 0.28,
): void {
  const d = 0.27
  // Lower folded pants layer
  parts.add('cabinet-gear-orange', kit.suitOrange, boxGeo(x, y, baseZ + 0.024, width, d, 0.048))
  parts.add('cabinet-gear-orange', kit.suitOrange, cylGeo(x, y - d / 2, baseZ + 0.024, 0.023, 0.023, width, 'x', 8))
  // Upper folded jacket layer (slightly narrower for natural garment stack)
  parts.add('cabinet-gear-orange', kit.suitOrange, boxGeo(x, y + 0.004, baseZ + 0.070, width * 0.94, d * 0.95, 0.044))
  parts.add('cabinet-gear-orange', kit.suitOrange, cylGeo(x, y - d * 0.47, baseZ + 0.070, 0.021, 0.021, width * 0.94, 'x', 8))
  // Double fluorescent yellow-green + silver reflective safety bands along front folds
  for (const [fz, fw, fy] of [
    [baseZ + 0.024, width * 0.96, y - d / 2 - 0.023],
    [baseZ + 0.070, width * 0.90, y - d * 0.47 - 0.021],
  ] as const) {
    parts.add('cabinet-gear-yellow', kit.reflectiveYellow, boxGeo(x, fy, fz, fw, 0.004, 0.024))
    parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x, fy - 0.0012, fz, fw, 0.003, 0.009))
  }
}

/** Sculpted firefighter helmet (消防头盔): domed shell, crown crest, flared brim & dark visor. */
function addFireHelmet(
  parts: PartBuckets,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  // Smooth glossy dome shell
  parts.add('cabinet-gear-helmet', kit.helmetRed, latheZ(x, y, baseZ + 0.012, [
    [0.118, 0],
    [0.116, 0.032],
    [0.109, 0.068],
    [0.094, 0.102],
    [0.070, 0.130],
    [0.038, 0.148],
    [0.001, 0.155],
  ], 12))
  // Swept perimeter brim + elongated rear neck-protector flare
  parts.add('cabinet-gear-helmet', kit.helmetRed, cylGeo(x, y + 0.008, baseZ + 0.016, 0.122, 0.136, 0.016, 'z', 12))
  parts.add('cabinet-gear-helmet', kit.helmetRed, boxGeo(x, y + 0.078, baseZ + 0.014, 0.185, 0.115, 0.014, 0.16, 0, 0))
  // Raised central longitudinal comb / crown reinforcement ridge
  parts.add('cabinet-gear-helmet', kit.helmetRed, boxGeo(x, y + 0.005, baseZ + 0.148, 0.024, 0.175, 0.032))
  parts.add('cabinet-gear-helmet', kit.helmetRed, cylGeo(x, y - 0.078, baseZ + 0.142, 0.012, 0.012, 0.026, 'x', 6))
  // Dark rubber rim edging + front flip-down smoked polycarbonate visor
  parts.add('cabinet-gear-rubber', kit.rubber, cylGeo(x, y + 0.008, baseZ + 0.007, 0.135, 0.138, 0.009, 'z', 12, true))
  parts.add('cabinet-visor', kit.visorDark, boxGeo(x, y - 0.114, baseZ + 0.044, 0.128, 0.024, 0.056, -0.22, 0, 0))
  // High-visibility fluorescent side reflective strips & front crest emblem
  for (const sx of [-1, 1]) {
    parts.add('cabinet-gear-yellow', kit.reflectiveYellow, boxGeo(x + sx * 0.110, y - 0.010, baseZ + 0.074, 0.010, 0.095, 0.016, 0, sx * 0.20, 0))
  }
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, boxGeo(x, y - 0.106, baseZ + 0.104, 0.032, 0.010, 0.034, -0.35, 0, 0))
}

/** Coiled white canvas fire hose roll (消防水带) with printed outer wrap & aluminum coupling. */
function addCoiledFireHose(
  parts: PartBuckets,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
  radius = 0.128,
  height = 0.092,
): void {
  // White canvas coil body + stepped inner coil rings + dark center core
  parts.add('cabinet-gear-hose', kit.hoseWhite, cylGeo(x, y, baseZ + height / 2, radius, radius, height, 'z', 14))
  parts.add('cabinet-gear-rubber', kit.rubber, cylGeo(x, y, baseZ + height + 0.001, radius * 0.24, radius * 0.24, 0.004, 'z', 8))
  // Printed red-striped canvas stencil wrap around the visible front half of the hose coil
  parts.add('cabinet-gear-atlas', kit.gearAtlas, fireAtlasCylinderWrap(
    x, y, baseZ + height / 2, radius + 0.0018, height * 0.90, 2.35, FIRE_ATLAS_CELLS.hoseCanvas, isHighDetail() ? 10 : 5,
  ))
  // Machined aluminum Storz/KD coupling (接头) tucked on the +x front edge of the roll
  const cx = x + radius * 0.88
  const cy = y - radius * 0.52
  const cz = baseZ + height * 0.50
  parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(cx, cy, cz, 0.031, 0.033, 0.056, 'y', 10))
  if (isHighDetail()) {
    parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(cx, cy - 0.022, cz, 0.038, 0.038, 0.014, 'y', 10))
    // Coupling locking lugs
    for (const dz of [-0.036, 0.036]) {
      parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(cx, cy - 0.022, cz + dz, 0.014, 0.016, 0.012))
    }
  }
}

/** Turned aluminum fire hose water nozzle (水枪) standing upright. */
function addFireNozzle(
  parts: PartBuckets,
  mats: ModelMaterials,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  parts.add('cabinet-hardware-chrome', kit.chrome, latheZ(x, y, baseZ, [
    [0.039, 0],
    [0.039, 0.014],
    [0.033, 0.024],
    [0.033, 0.052],
    [0.037, 0.058],
    [0.029, 0.068],
    [0.025, 0.145],
    [0.020, 0.255],
    [0.015, 0.340],
    [0.016, 0.355],
    [0.011, 0.365],
  ], 10))
  // Coupling ears & red identification ring
  for (const sx of [-0.038, 0.038]) {
    parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x + sx, y, baseZ + 0.018, 0.014, 0.012, 0.018))
  }
  parts.add('cabinet-extinguishers', mats.exitRed, cylGeo(x, y, baseZ + 0.175, 0.0255, 0.0245, 0.020, 'z', 12, true))
}

/** Printed red smoke-escape respirator carton (防毒面罩). */
function addRespiratorBox(
  parts: PartBuckets,
  mats: ModelMaterials,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  const bw = 0.132, bd = 0.115, bh = 0.215
  parts.add('cabinet-extinguishers', mats.exitRed, boxGeo(x, y, baseZ + bh / 2, bw, bd, bh))
  // Beveled top carton flap & carry strap loop
  parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(x, y, baseZ + bh + 0.005, bw - 0.006, bd - 0.006, 0.010))
  parts.add('cabinet-gear-yellow', kit.reflectiveYellow, boxGeo(x, y, baseZ + bh + 0.016, 0.052, 0.012, 0.012))
  // Front printed carton art from fire-gear-atlas
  parts.add('cabinet-gear-atlas', kit.gearAtlas, fireAtlasQuad(
    x, y - bd / 2 - 0.0012, baseZ + bh / 2, bw - 0.008, bh - 0.010, FIRE_ATLAS_CELLS.respiratorBox,
  ))
}

/** Upright crimson fire blanket vinyl pouch (灭火毯) with dangling release straps. */
function addFireBlanketPouch(
  parts: PartBuckets,
  mats: ModelMaterials,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  const bw = 0.145, bd = 0.036, bh = 0.240
  parts.add('cabinet-extinguishers', mats.exitRed, boxGeo(x, y, baseZ + bh / 2 + 0.016, bw, bd, bh))
  parts.add('cabinet-gear-atlas', kit.gearAtlas, fireAtlasQuad(
    x, y - bd / 2 - 0.0012, baseZ + bh / 2 + 0.016, bw - 0.008, bh - 0.010, FIRE_ATLAS_CELLS.fireBlanket,
  ))
  // Twin hanging black pull-down release tabs beneath pouch
  for (const dx of [-0.034, 0.034]) {
    parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(x + dx, y - 0.004, baseZ + 0.012, 0.016, 0.006, 0.024))
  }
}

/** Heavy-duty black/red multi-LED fire searchlight (强光手电筒) resting on shelf. */
function addFireSearchlight(
  parts: PartBuckets,
  mats: ModelMaterials,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  const rHead = 0.058
  const rBody = 0.042
  const zc = baseZ + rHead
  // Black ribbed cylinder body + support foot + top carry grip
  parts.add('cabinet-gear-rubber', kit.rubber, cylGeo(x, y + 0.028, zc, rBody, rBody * 0.94, 0.165, 'y', 14))
  parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(x, y + 0.025, baseZ + 0.012, 0.056, 0.120, 0.024))
  parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(x, y + 0.025, zc + rBody + 0.024, 0.022, 0.115, 0.016))
  for (const dy of [-0.044, 0.044]) {
    parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(x, y + 0.025 + dy, zc + rBody + 0.010, 0.022, 0.016, 0.024))
  }
  // Iconic bright red circular head bezel + recessed multi-LED reflector face facing -y
  parts.add('cabinet-extinguishers', mats.exitRed, cylGeo(x, y - 0.068, zc, rHead, rBody * 1.12, 0.044, 'y', 16))
  parts.add('cabinet-gear-atlas', kit.gearAtlas, fireAtlasDisk(x, y - 0.091, zc, rHead - 0.008, FIRE_ATLAS_CELLS.flashlightLens, isHighDetail() ? 16 : 8))
}

/** Sculpted fireman's waist axe (消防腰斧) resting cleanly on a shelf. */
function addFireAxe(
  parts: PartBuckets,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  const zc = baseZ + 0.026
  // Contoured black rubber handle lying along X
  parts.add('cabinet-gear-rubber', kit.rubber, cylGeo(x - 0.045, y, zc, 0.016, 0.014, 0.220, 'x', 10))
  parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x - 0.160, y, zc, 0.022, 0.022, 0.020))
  // Machined steel axe head: flat cutting blade forward (-y) + curved pick spike rear (+y)
  parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x + 0.068, y - 0.008, zc, 0.042, 0.095, 0.016))
  parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x + 0.068, y - 0.056, zc, 0.068, 0.022, 0.008))
  parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x + 0.072, y + 0.052, zc, 0.022, 0.056, 0.010, 0, 0, -0.25))
}

/** Coiled black-and-orange fireman safety belt (消防腰带) with metal buckle. */
function addSafetyBelt(
  parts: PartBuckets,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  const bh = 0.068
  parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(x, y, baseZ + bh / 2, 0.125, 0.072, bh))
  // Orange woven safety stripes wrapping the black webbing
  for (const dz of [-0.016, 0.016]) {
    parts.add('cabinet-gear-orange', kit.suitOrange, boxGeo(x, y, baseZ + bh / 2 + dz, 0.128, 0.075, 0.012))
  }
  // Chrome rectangular belt buckle frame & prongs on front (-y)
  const fy = y - 0.040
  parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x + 0.018, fy, baseZ + bh - 0.004, 0.064, 0.008, 0.008))
  parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x + 0.018, fy, baseZ + 0.004, 0.064, 0.008, 0.008))
  for (const dx of [-0.012, 0.018, 0.048]) {
    parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(x + dx, fy, baseZ + bh / 2, 0.008, 0.008, bh))
  }
}

/** Pair of orange firefighter gloves (消防手套) with fluorescent reflective cuffs. */
function addFireGloves(
  parts: PartBuckets,
  kit: ReturnType<typeof fireCabinetMaterials>,
  x: number,
  y: number,
  baseZ: number,
): void {
  for (const [i, dx] of [-0.048, 0.048].entries()) {
    const gx = x + dx
    const gz = baseZ + 0.014 + i * 0.004
    parts.add('cabinet-gear-orange', kit.suitOrange, boxGeo(gx, y, gz, 0.082, 0.175, 0.022))
    parts.add('cabinet-gear-orange', kit.suitOrange, boxGeo(gx + (i === 0 ? 0.040 : -0.040), y - 0.010, gz, 0.028, 0.062, 0.018, 0, 0, i === 0 ? -0.4 : 0.4))
    parts.add('cabinet-gear-yellow', kit.reflectiveYellow, boxGeo(gx, y + 0.042, gz + 0.003, 0.085, 0.026, 0.022))
    parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(gx, y + 0.042, gz + 0.004, 0.086, 0.010, 0.023))
  }
}

/* ------------------------------------------- large glazed fire station */

/**
 * Full 2-cell double-glazed micro fire station cabinet (`微型消防站`,
 * 1.50 × 0.50 × 2.00 m): folded steel outer shell, louvers, shaded interior with
 * shelf pilaster tracks, double glass doors with rubber gaskets, 6 barrel hinges,
 * screws/rivets, twin recessed chrome pulls, cam-lock with hanging key, vertical
 * yellow silk-screen lettering, and a complete sculpted firefighting equipment set.
 */
function buildGlassCabinet(mats: ModelMaterials): THREE.Group {
  const g = new THREE.Group()
  const high = isHighDetail()
  const low = isLowDetail()
  const kit = fireCabinetMaterials(mats)
  const { width: w, depth: d, height: h } = extinguisherSpec('glass')
  const parts = new PartBuckets()

  const shellT = 0.022
  const plinthH = 0.072
  const roofH = 0.036
  const deckZ = plinthH + 0.016 // 0.088 interior floor deck
  const ceilZ = h - roofH       // 1.964 interior ceiling underside
  const doorFrontY = -d / 2 + 0.006 // -0.244 (leaving 6 mm margin for handles/lock/screws within -0.250)
  const doorBackY = doorFrontY + 0.022
  const paneY = (doorFrontY + doorBackY) / 2 // -0.233
  const backInnerY = d / 2 - shellT // +0.228
  const doorW = 0.718
  const doorH = 1.868
  const doorZc = (plinthH + 0.020 + h - roofH) / 2 // 1.028
  const stileW = 0.062
  const railH = 0.068
  const glassW = doorW - 2 * stileW // 0.594
  const glassH = doorH - 2 * railH  // 1.732
  const bezelW = 0.011

  if (low) {
    parts.add('cabinet-shell', mats.exitRed, fiveFaceBoxGeo(0, 0.008, h / 2, w, d - 0.016, h))
    for (const side of [-1, 1] as const) {
      const dx = side * 0.366
      for (const sgn of [-1, 1]) {
        const sx = dx + sgn * (doorW / 2 - stileW / 2)
        parts.add('cabinet-frame', mats.exitRed, frontQuadGeo(sx, doorFrontY, doorZc, stileW, doorH))
        const rz = doorZc + sgn * (doorH / 2 - railH / 2)
        parts.add('cabinet-frame', mats.exitRed, frontQuadGeo(dx, doorFrontY, rz, glassW, railH))
      }
      const pane = plate(g, mats.glass, glassW - 2 * bezelW, glassH - 2 * bezelW, dx, paneY, doorZc, 0)
      pane.name = 'cabinet-pane'
    }
    parts.flush(g)
    const label = plate(g, mats.fireStationLabels, 1.40, 1.75, 0, paneY - 0.003, 1.00, 0)
    label.name = 'cabinet-label'
    return g
  }

  // 1) Recessed base plinth / toe-kick & 4 rubber corner leveling pads (z = 0..0.072)
  if (high) {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        parts.add('cabinet-gear-rubber', kit.rubber, cylGeo(
          sx * (w / 2 - 0.075), sy * (d / 2 - 0.065), 0.006, 0.024, 0.026, 0.012, 'z', 10,
        ))
      }
    }
  }
  parts.add('cabinet-shell', mats.exitRed, boxGeo(0, 0.012, plinthH / 2 + 0.006, w - 0.016, d - 0.032, plinthH - 0.012))
  // Recessed dark shadow kickplate lip across front base
  parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(0, -d / 2 + 0.028, 0.038, w - 0.044, 0.012, 0.054))

  // 2) Outer red folded sheet-steel shell
  // Top cornice cap (exact top z = 2.000, exact width 1.500, exact back +0.250)
  parts.add('cabinet-shell', mats.exitRed, boxGeo(0, 0.003, h - roofH / 2, w, d - 0.006, roofH))
  // Outer back panel
  parts.add('cabinet-shell', mats.exitRed, boxGeo(0, d / 2 - shellT / 2, (plinthH + h - roofH) / 2, w, shellT, h - roofH - plinthH))
  // Outer left & right side walls (inset 8.5 mm beneath the 1.500 m top cornice so side louvers stay strictly inside 1.500 m)
  const sideOuterX = w / 2 - 0.0085
  for (const sx of [-1, 1]) {
    parts.add('cabinet-shell', mats.exitRed, boxGeo(
      sx * (sideOuterX - shellT / 2), 0.011, (plinthH + h - roofH) / 2, shellT, d - 0.022, h - roofH - plinthH,
    ))
  }
  // Bottom cabinet deck front apron
  parts.add('cabinet-shell', mats.exitRed, boxGeo(0, 0.005, plinthH + 0.008, w - 0.012, d - 0.018, 0.016))

  // Top stepped crown hem, rear stiffening ribs & side ventilation louver banks
  if (high) parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(0, 0.004, h - 0.003, w - 0.028, d - 0.032, 0.006))
  for (const sx of [-1, 1] as const) {
    addSideLouvers(parts, kit.doorTrimRed, mats.darkSteel, sx * sideOuterX, sx, 0.01, 0.34, 0.24, 6, 0.022)
    addSideLouvers(parts, kit.doorTrimRed, mats.darkSteel, sx * sideOuterX, sx, 0.01, 1.72, 0.24, 6, 0.022)
    // Top cornice & side skirt corner screws
    for (const sy of [-0.17, 0.17]) {
      addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, sx * (w / 2 - 0.0015), sy, h - roofH * 0.5, sx < 0 ? '-x' : '+x', 0.0036, 0.0014)
      addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, sx * sideOuterX, sy, plinthH + 0.008, sx < 0 ? '-x' : '+x', 0.0036, 0.0022)
    }
  }
  if (high) {
    for (const rx of [-0.46, 0, 0.46]) {
      parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(rx, d / 2 - 0.002, 1.02, 0.026, 0.004, 1.78))
    }
  }

  // 3) Darker shaded red interior lining, central partition, pilaster tracks & folded shelves
  const innerW = 2 * (sideOuterX - shellT) // 1.444
  const innerD = backInnerY - doorBackY // 0.451
  const innerYc = (backInnerY + doorBackY) / 2 // +0.0025
  const innerH = ceilZ - deckZ // 1.876
  const innerZc = (ceilZ + deckZ) / 2

  parts.add('cabinet-interior', kit.interiorRed, boxGeo(0, backInnerY - 0.004, innerZc, innerW, 0.008, innerH))
  for (const sx of [-1, 1]) {
    parts.add('cabinet-interior', kit.interiorRed, boxGeo(sx * (innerW / 2 - 0.004), innerYc, innerZc, 0.008, innerD, innerH))
  }
  parts.add('cabinet-interior', kit.interiorRed, boxGeo(0, innerYc, deckZ - 0.004, innerW, innerD, 0.008))
  parts.add('cabinet-interior', kit.interiorRed, boxGeo(0, innerYc, ceilZ - 0.004, innerW, innerD, 0.008))
  // Central vertical partition dividing left & right bays
  const divT = 0.020
  parts.add('cabinet-interior', kit.interiorRed, boxGeo(0, innerYc + 0.004, innerZc, divT, innerD - 0.008, innerH))
  if (high) {
    // Perforated vertical shelf-support pilaster tracks inside both bays (as in reference photo 2)
    for (const px of [-innerW / 2 + 0.012, -divT / 2 - 0.008, divT / 2 + 0.008, innerW / 2 - 0.012]) {
      for (const py of [doorBackY + 0.045, backInnerY - 0.045]) {
        parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(px, py, innerZc, 0.008, 0.018, innerH - 0.08))
      }
    }
  }
  // Folded steel shelves with bent 20 mm front stiffening lips + chrome support clips
  const bayW = (innerW - divT) / 2 - 0.012 // 0.706
  const leftBayX = -(divT / 2 + bayW / 2 + 0.004)  // -0.367
  const rightBayX = +(divT / 2 + bayW / 2 + 0.004) // +0.367
  const shelfD = innerD - 0.022
  const shelfY = innerYc + 0.008
  const shelfFrontY = shelfY - shelfD / 2
  const addShelf = (bx: number, z: number) => {
    parts.add('cabinet-interior', kit.interiorRed, boxGeo(bx, shelfY, z - 0.007, bayW, shelfD, 0.014))
    if (high) {
      // Bent front stiffening flange
      parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(bx, shelfFrontY + 0.004, z - 0.014, bayW, 0.008, 0.022))
      // Small chrome shelf support brackets under front corners
      for (const side of [-1, 1]) {
        parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(
          bx + side * (bayW / 2 - 0.008), shelfFrontY + 0.036, z - 0.021, 0.012, 0.022, 0.014,
        ))
      }
    }
  }
  // Left bay shelves: boots (0.088..0.64), hoses/nozzles (0.64..1.10), masks/blankets (1.10..1.52), suits/helmets (1.52..1.96)
  for (const lz of [0.64, 1.10, 1.52]) addShelf(leftBayX, lz)
  // Right bay shelves: tall extinguishers (0.088..0.86), flashlight/masks/belt (0.86..1.22), axe/gloves/poles (1.22..1.52), suit/helmet (1.52..1.96)
  for (const rz of [0.86, 1.22, 1.52]) addShelf(rightBayX, rz)

  // 4) Double glazed steel doors with rubber glazing gaskets, screws, hinges, recessed chrome handles & key lock
  const doorT = doorBackY - doorFrontY // 0.022
  const doorYc = (doorFrontY + doorBackY) / 2

  // Dark perimeter & center-meeting shadow reveal strip behind door edges
  parts.add('cabinet-hardware-dark', mats.black, boxGeo(0, doorBackY + 0.003, doorZc, 0.028, 0.006, doorH))
  for (const side of [-1, 1] as const) {
    const dx = side * 0.366
    const outerX = dx + side * (doorW / 2)
    const innerX = dx - side * (doorW / 2)

    // Main folded door frame stiles & rails (`cabinet-frame`)
    for (const sgn of [-1, 1]) {
      const sx = dx + sgn * (doorW / 2 - stileW / 2)
      parts.add('cabinet-frame', mats.exitRed, boxGeo(sx, doorYc, doorZc, stileW, doorT, doorH))
      const rz = doorZc + sgn * (doorH / 2 - railH / 2)
      parts.add('cabinet-frame', mats.exitRed, boxGeo(dx, doorYc, rz, glassW, doorT, railH))
    }

    if (high) {
      // Stepped inner glazing bezel + continuous black EPDM rubber glass-retention gasket
      const gasketW = 0.009
      for (const sgn of [-1, 1]) {
        // Vertical inner bezel & gasket
        parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(dx + sgn * (glassW / 2 - bezelW / 2), doorFrontY + 0.004, doorZc, bezelW, 0.008, glassH))
        parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(dx + sgn * (glassW / 2 - bezelW - gasketW / 2), paneY, doorZc, gasketW, 0.012, glassH - 2 * bezelW))
        // Horizontal inner bezel & gasket
        parts.add('cabinet-trim-red', kit.doorTrimRed, boxGeo(dx, doorFrontY + 0.004, doorZc + sgn * (glassH / 2 - bezelW / 2), glassW - 2 * bezelW, 0.008, bezelW))
        parts.add('cabinet-gear-rubber', kit.rubber, boxGeo(dx, paneY, doorZc + sgn * (glassH / 2 - bezelW - gasketW / 2), glassW - 2 * (bezelW + gasketW), 0.012, gasketW))
      }

      // Visible stainless frame screws / rivets around the mitered perimeter & glazing retainer
      // (with subtle dark washer collars + corner miter weld seams for crisp close-up realism)
      const screwOuterX = outerX - side * (stileW * 0.48)
      const screwInnerX = innerX + side * (stileW * 0.48)
      const screwTopZ = doorZc + doorH / 2 - railH * 0.48
      const screwBotZ = doorZc - doorH / 2 + railH * 0.48
      for (const sx of [screwOuterX, screwInnerX]) {
        for (const sz of [screwBotZ, doorZc - 0.44, doorZc + 0.44, screwTopZ]) {
          addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, sx, doorFrontY, sz, '-y', 0.0050, 0.0028, mats.darkSteel)
        }
      }
      for (const sz of [screwBotZ, screwTopZ]) {
        addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, dx, doorFrontY, sz, '-y', 0.0050, 0.0028, mats.darkSteel)
      }
      // Subtle dark corner miter seams where door stiles meet top & bottom rails
      for (const sxSign of [-1, 1]) {
        for (const szSign of [-1, 1]) {
          const mx = dx + sxSign * (doorW / 2 - stileW * 0.5)
          const mz = doorZc + szSign * (doorH / 2 - railH * 0.5)
          parts.add('cabinet-hardware-dark', mats.darkSteel, boxGeo(
            mx, doorFrontY - 0.0004, mz, 0.0022, 0.0012, stileW * 1.18, 0, sxSign * szSign * -0.785, 0,
          ))
        }
      }
    }

    // 3 heavy-duty exposed barrel hinges along each outer door edge
    for (const hz of [0.28, 1.03, 1.78]) {
      addBarrelHinge(parts, kit.doorTrimRed, kit.chrome, outerX, doorFrontY + 0.003, hz, side, 1.0)
    }

    // Recessed brushed-stainless vertical pocket pull handle on meeting stile (matches reference photos 2 & 3)
    const handleX = innerX + side * (stileW * 0.50)
    const handleZ = 1.05
    parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(handleX, doorFrontY - 0.0018, handleZ, 0.036, 0.004, 0.146))
    parts.add('cabinet-hardware-dark', mats.black, boxGeo(handleX, doorFrontY - 0.0028, handleZ, 0.022, 0.003, 0.106))
    if (high) {
      parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(handleX + side * 0.004, doorFrontY - 0.0036, handleZ, 0.007, 0.004, 0.098))
      for (const dz of [-0.062, 0.062]) {
        addScrew(parts, 'cabinet-hardware-chrome', kit.chrome, handleX, doorFrontY - 0.0035, handleZ + dz, '-y', 0.003, 0.0014)
      }
    }

    // Clear glass glazing pane (`cabinet-pane`, kept as individual PlaneGeometry per door)
    const pane = plate(g, mats.glass, glassW - 2 * bezelW, glassH - 2 * bezelW, dx, paneY, doorZc, 0)
    pane.name = 'cabinet-pane'
  }

  // Chrome cam-lock cylinder + hanging brass key right below the right door handle (reference photos 2 & 3)
  const lockX = 0.007 + stileW * 0.50
  const lockZ = 0.925
  parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(lockX, doorFrontY - 0.0022, lockZ, 0.012, 0.013, 0.0045, 'y', 12))
  if (high) {
    parts.add('cabinet-hardware-dark', mats.black, boxGeo(lockX, doorFrontY - 0.0042, lockZ, 0.0026, 0.0012, 0.010))
    // Small hanging key bow angled gently down from the keyhole (staying inside y >= -0.250)
    parts.add('cabinet-hardware-brass', kit.brass, cylGeo(lockX, doorFrontY - 0.0040, lockZ - 0.017, 0.009, 0.009, 0.0022, 'y', 8))
    parts.add('cabinet-hardware-brass', kit.brass, boxGeo(lockX, doorFrontY - 0.0040, lockZ - 0.007, 0.004, 0.0022, 0.012))

    // Magnetic catch plates at top & bottom of central divider
    for (const cz of [deckZ + 0.016, ceilZ - 0.016]) {
      parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(0, doorBackY + 0.012, cz, 0.044, 0.018, 0.014))
    }
  }

  // 5) Sculpted internal firefighting equipment (matching reference photos 2, 3 & 4)

  // --- LEFT BAY ---
  // Bottom (z = 0.088..0.64): 4 black rubber firefighter boots with yellow soles & cuffs
  for (const bx of [-0.615, -0.450, -0.285, -0.120]) {
    addFireBoot(parts, kit, bx, 0.035, deckZ)
  }

  // Lower-Mid shelf (z = 0.64..1.10): 2 stacked coiled white canvas fire hoses + 2 aluminum water nozzles
  addCoiledFireHose(parts, kit, -0.525, 0.015, 0.64, 0.130, 0.094)
  addCoiledFireHose(parts, kit, -0.525, 0.015, 0.736, 0.124, 0.090)
  addFireNozzle(parts, mats, kit, -0.245, -0.010, 0.64)
  addFireNozzle(parts, mats, kit, -0.125, -0.010, 0.64)
  // Loose machined hose coupling (接头) beside the nozzles
  parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(-0.245, 0.110, 0.674, 0.033, 0.033, 0.072, 'x', 12))
  parts.add('cabinet-hardware-chrome', kit.chrome, cylGeo(-0.245, 0.110, 0.674, 0.040, 0.040, 0.016, 'x', 12))

  // Upper-Mid shelf (z = 1.10..1.52): 3 printed red respirator boxes (防毒面罩) + 2 red fire blanket pouches (灭火毯)
  for (const rx of [-0.620, -0.472, -0.324]) {
    addRespiratorBox(parts, mats, kit, rx, -0.025, 1.10)
  }
  addFireBlanketPouch(parts, mats, kit, -0.125, -0.060, 1.10)
  addFireBlanketPouch(parts, mats, kit, -0.125, 0.015, 1.10)

  // Top shelf (z = 1.52..1.96): 2 folded orange-red turnout suits + 2 sculpted fire helmets
  for (const tx of [-0.545, -0.200]) {
    addFoldedTurnoutSuit(parts, kit, tx, 0.025, 1.52, 0.285)
    addFireHelmet(parts, kit, tx, 0.020, 1.612)
  }

  // --- RIGHT BAY ---
  // Tall Bottom bay (z = 0.088..0.86): 2 full-size 5 kg ABC dry-powder extinguishers + 1 tall CO2 extinguisher
  addDryPowderExtinguisher(parts, mats, kit, 0.155, -0.010, deckZ, 1.05)
  addDryPowderExtinguisher(parts, mats, kit, 0.375, -0.010, deckZ, 1.05)
  addCo2Extinguisher(parts, mats, kit, 0.575, 0.005, deckZ)

  // Mid shelf (z = 0.86..1.22): LED searchlight (强光手电筒) + coiled safety belt (消防腰带) + 2 respirator boxes
  addFireSearchlight(parts, mats, kit, 0.150, -0.020, 0.86)
  addSafetyBelt(parts, kit, 0.335, -0.035, 0.86)
  addRespiratorBox(parts, mats, kit, 0.505, -0.025, 0.86)
  addRespiratorBox(parts, mats, kit, 0.648, -0.025, 0.86)

  // Upper-Mid shelf (z = 1.22..1.52): Fireman's waist axe (消防腰斧) + fire gloves (消防手套) + wooden-handle fire poles
  addFireAxe(parts, kit, 0.235, -0.025, 1.22)
  addFireGloves(parts, kit, 0.545, -0.015, 1.22)
  // Twin wooden-handle fire pry-bar/hook poles resting horizontally along the rear of the shelf (reference photos 2 & 3)
  for (const [py, pz] of [[0.115, 1.244], [0.165, 1.248]] as const) {
    parts.add('cabinet-gear-wood', mats.woodLight, cylGeo(0.365, py, pz, 0.014, 0.014, 0.62, 'x', 10))
    parts.add('cabinet-extinguishers', mats.exitRed, cylGeo(0.065, py, pz, 0.017, 0.017, 0.065, 'x', 10))
    parts.add('cabinet-hardware-chrome', kit.chrome, boxGeo(0.675, py, pz, 0.045, 0.024, 0.018))
  }

  // Top shelf (z = 1.52..1.96): folded turnout suit + fire helmet positioned cleanly on right half
  // (keeping x ≈ +0.10 open all the way to the back wall for clear interior visibility).
  addFoldedTurnoutSuit(parts, kit, 0.455, 0.030, 1.52, 0.310)
  addFireHelmet(parts, kit, 0.455, 0.025, 1.612)

  parts.flush(g)

  // 6) Golden-yellow silk-screened glass lettering (3 mm in front of glass panes, zero Z-fighting)
  const label = plate(g, mats.fireStationLabels, 1.40, 1.75, 0, paneY - 0.003, 1.00, 0)
  label.name = 'cabinet-label'

  return g
}

/* --------------------------------------------------------------- PieceBuilder */

export class ExtinguisherModel extends PieceBuilder {
  readonly kind = 'extinguisher'

  build(mod: Extract<Module, { type: 'extinguisher' }>): THREE.Group {
    const variant = extinguisherVariant(mod.cfg.variant)
    const spec = extinguisherSpec(variant)
    const g = variant === 'glass'
      ? buildGlassCabinet(this.ctx.mats)
      : buildSteelCabinet(this.ctx.mats, variant === 'compact')
    // The two-cell cabinet sits centrally across its reserved run, beside its anchor.
    if (spec.cells === 2) for (const child of g.children) child.position.x += 0.5
    return placeLocalAtEdge(g, mod, spec.depth, this.ctx.data?.modules)
  }
}
