// Ceiling-mounted 监控 variants (§5.7): 枪机, 球机 and 半球机.

import * as THREE from 'three'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, modelCeilingLocal, slab, placeLocal } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { isHighDetail, isLowDetail, tierCylinderGeometry, tierSegments } from '../tierGeometry.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

/** The head, in metres, below the surface a hung 监控 hangs from: its own stem's drop plus the
 *  half-height of the housing it carries. */
const CCTV_HANG = 0.22

/**
 * Ceiling camera (监控, 装饰): a rounded white bullet housing, a recessed dark
 * optical panel and an arched sun hood, carried on a
 * steel arm from a ceiling plate. The head looks along the piece's local −y, so the
 * placement rotation aims it; the whole assembly sits inside its own cell, hung
 * rather than standing.
 *
 * It is a prop: no line of sight is simulated, so the piece never changes what an
 * agent can see or where one walks. The head is a child group tipped about x, which
 * is the one rotation that leaves its lens dead ahead and its tilt down the −y axis
 * whatever `rot` does to the piece as a whole.
 */
/**
 * Bright 3D viewing-direction arrow placed just in front of a bullet camera's
 * lens (`local -y`), pointing outward along its sightline. Used for placement
 * previews so the front of the housing is obvious from every angle.
 */
export function buildCctvDirectionArrow(mat: THREE.Material, ceiling = 3): THREE.Group {
  const arrow = new THREE.Group()
  arrow.name = 'preview-direction-arrow'
  const s = 0.65
  const gap = 0.06 * s
  const shaftLen = 0.28 * s
  const shaftWidth = 0.10 * s
  const shaftDepth = 0.06 * s
  const headLength = 0.26 * s
  const headRadius = 0.14 * s
  const x = -0.05
  const faceY = -0.22
  const z = ceiling - CCTV_HANG - 0.15
  const shaft = slab(arrow, mat, x, faceY - gap - shaftLen / 2, z, shaftWidth, shaftLen, shaftDepth)
  shaft.name = 'preview-direction-arrow'
  const head = new THREE.Mesh(new THREE.ConeGeometry(headRadius, headLength, 4), mat)
  head.name = 'preview-direction-arrow'
  head.position.set(x, faceY - gap - shaftLen - headLength / 2, z)
  head.rotation.z = Math.PI
  arrow.add(head)
  return arrow
}

function buildCctv(mats: ModelMaterials, ceiling = 3, preview = false): THREE.Group {
  const g = new THREE.Group()
  const low = isLowDetail(), high = isHighDetail()
  // The head rides **just under** the surface the piece hangs from (`hangCeilingLocal`): the slab
  // over its cell, or the line the player aimed at — its own 0.22 m of stem, so it hugs that
  // surface instead of dropping a metre clear of it.
  const headZ = ceiling - CCTV_HANG - 0.15
  // The mount is slim: a 0.14 m ceiling plate, a thin stem, a small clamp.
  const rodTop = ceiling - 0.004
  const plateH = 0.04 - CEILING_MOUNT_CLEARANCE
  slab(g, mats.darkSteel, 0.1, 0, ceiling - CEILING_MOUNT_CLEARANCE - plateH / 2, 0.14, 0.14, plateH)
  slab(g, mats.steel, 0.1, 0, (headZ + 0.15 + rodTop) / 2, 0.028, 0.028, rodTop - (headZ + 0.15))
  slab(g, mats.darkSteel, 0.1, 0, headZ + 0.125, 0.09, 0.08, 0.09)
  slab(g, mats.steel, 0.03, 0, headZ + 0.09, 0.16, 0.032, 0.032)
  slab(g, mats.darkSteel, -0.05, 0, headZ + 0.05, 0.07, 0.07, 0.07)

  if (!low) {
    // Hanging-pole mechanical details: bolted ceiling flange anchor bolts, upper locknut collar,
    // bolted clevis saddle + cross-bolt on top of the elbow clamp, horizontal-arm compression
    // collar, conduit gland, and swivel knuckle tilt-lock bolt.
    const hw = new DisplayFrameHardware()
    hw.ceilingMountHardware(0.1, 0, ceiling, 0.14, 0.14, 0.04, 0.028, headZ + 0.170, 'steel')
    // Elbow block clamp bolts + rear conduit cable gland.
    for (const sy of [-1, 1]) {
      hw.screw(sy < 0 ? '-y' : '+y', 0.1, sy * 0.040, headZ + 0.125, 0.0045, 0.0024)
    }
    if (high) hw.cableGland('+x', 0.145, 0, headZ + 0.125, 0.0085, 0.011)
    // Horizontal arm exit collar + hex locknut at elbow and swivel knuckle.
    hw.cyl('steel', 0.048, 0, headZ + 0.09, 0.024, 0.012, 'x', 8)
    if (high) {
      hw.cyl('steel', 0.038, 0, headZ + 0.09, 0.021, 0.009, 'x', 6)
      hw.cyl('steel', -0.015, 0, headZ + 0.086, 0.022, 0.010, 'x', 6)
    }
    // Swivel knuckle tilt-lock clevis cross-bolt + flange washers.
    hw.cyl('steel', -0.05, 0, headZ + 0.05, 0.0065, 0.084, 'x', 6)
    if (high) {
      for (const sx of [-0.036, 0.036]) {
        hw.cyl('steel', -0.05 + sx, 0, headZ + 0.05, 0.010, 0.004, 'x', 8)
      }
    }
    hw.flush(g, { darkSteel: mats.darkSteel, steel: mats.steel, black: mats.black }, { prefix: 'cctv-pole-hardware' })
  }
  // The head, tipped 12° down at the concourse, built about its own x = 0 so the body,
  // the hood and the lens all sit on one axis.
  const head = new THREE.Group()
  head.position.set(-0.05, -0.02, headZ)
  head.rotation.x = 0.21
  g.add(head)
  // Rounded end profiles run the whole length of the enclosure. The front stays
  // white around the inset optical panel, rather than turning the whole cap black.
  roundedHousing(head, mats.white, 'cctv-body', 0.15, 0.15, 0.04, 0.14, 0.28)
  if (high) roundedHousing(head, mats.steel, 'cctv-rear-seam', 0.151, 0.151, 0.04, 0.144, 0.004)
  if (!low) roundedHousing(head, mats.white, 'cctv-front-surround', 0.16, 0.16, 0.043, -0.14, 0.014)
  roundedHousing(head, mats.black, 'cctv-optical-panel', 0.108, 0.108, 0.022, -0.154, 0.003)
  // The hood wraps over the crown and drops down both sides. Its front lip
  // overhangs the face, with a clear gap above the white enclosure.
  if (!low) {
    const hoodProfile = new THREE.Shape()
    hoodProfile.moveTo(-0.09, -0.005)
    hoodProfile.lineTo(-0.087, 0.064)
    hoodProfile.quadraticCurveTo(-0.065, 0.116, 0, 0.116)
    hoodProfile.quadraticCurveTo(0.065, 0.116, 0.087, 0.064)
    hoodProfile.lineTo(0.09, -0.005)
    hoodProfile.lineTo(0.082, -0.004)
    hoodProfile.lineTo(0.079, 0.062)
    hoodProfile.quadraticCurveTo(0.059, 0.108, 0, 0.108)
    hoodProfile.quadraticCurveTo(-0.059, 0.108, -0.079, 0.062)
    hoodProfile.lineTo(-0.082, -0.004)
    hoodProfile.closePath()
    const hood = new THREE.Mesh(new THREE.ExtrudeGeometry(hoodProfile, { depth: 0.34, bevelEnabled: false, curveSegments: high ? 16 : 6 }), mats.white)
    hood.name = 'cctv-sun-hood'
    hood.rotation.x = Math.PI / 2
    hood.position.y = 0.148
    head.add(hood)
  }
  // Cylinder axes already run along Y: their circular ends face the corridor.
  const lens = new THREE.Mesh(tierCylinderGeometry(0.028, 0.03, 0.01, 32, 12, 8), mats.black)
  lens.position.set(0, -0.162, 0)
  head.add(lens)
  // One optical surface avoids overlapping transparent cylinder end caps.
  const opticalGlass = mats.tintedGlass.clone()
  opticalGlass.color.setHex(0x274b62)
  opticalGlass.transparent = false
  opticalGlass.opacity = 1
  opticalGlass.depthWrite = true
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.022, tierSegments(32, 12, 8)), opticalGlass)
  glass.rotation.x = Math.PI / 2
  glass.position.set(0, -0.17, 0)
  head.add(glass)
  // Clear IR illuminators form a ring entirely inside the central dark window.
  if (high) {
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6
      const led = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.003, 12), mats.steel)
      led.name = 'cctv-ir-led'
      led.position.set(Math.cos(angle) * 0.042, -0.159, Math.sin(angle) * 0.042)
      head.add(led)
    }
  }
  if (preview) {
    const arrow = buildCctvDirectionArrow(mats.ledGreen, ceiling)
    arrow.traverse(part => {
      if ((part as THREE.Mesh).isMesh) {
        part.userData.previewOpacity = 0.90
        part.userData.previewTint = 0x48e08a
        part.userData.previewBlockedTint = 0xff4b42
      }
    })
    g.add(arrow)
  }
  return g
}

/** Extrude a rounded X–Z profile from the back towards the local −y front. */
function roundedHousing(g: THREE.Group, mat: THREE.Material, name: string, width: number, height: number, radius: number, back: number, depth: number): void {
  if (!isHighDetail()) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, depth, height), mat)
    mesh.name = name
    mesh.position.y = back - depth / 2
    g.add(mesh)
    return
  }
  const x = width / 2, z = height / 2, r = radius
  const shape = new THREE.Shape()
  shape.moveTo(-x + r, -z)
  shape.lineTo(x - r, -z)
  shape.quadraticCurveTo(x, -z, x, -z + r)
  shape.lineTo(x, z - r)
  shape.quadraticCurveTo(x, z, x - r, z)
  shape.lineTo(-x + r, z)
  shape.quadraticCurveTo(-x, z, -x, z - r)
  shape.lineTo(-x, -z + r)
  shape.quadraticCurveTo(-x, -z, -x + r, -z)
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 12 }), mat)
  mesh.name = name
  mesh.rotation.x = Math.PI / 2
  mesh.position.y = back
  g.add(mesh)
}

/** Cylinders stand on world Z; camera lenses still look along local −y. */
function housing(g: THREE.Group, mat: THREE.Material, top: number, bottom: number, height: number, x: number, y: number, z: number): void {
  const mesh = new THREE.Mesh(tierCylinderGeometry(top, bottom, height, 40, 20, 8), mat)
  mesh.rotation.x = Math.PI / 2
  mesh.position.set(x, y, z)
  g.add(mesh)
}

/** Smoked lower hemisphere, with a visible swivel head and recessed optical glass. */
function cameraDome(g: THREE.Group, mats: ModelMaterials, radius: number, x: number, y: number, z: number): void {
  const head = new THREE.Group()
  head.position.set(x, y, z - radius * 0.18)
  head.rotation.x = 0.28
  g.add(head)
  const core = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.68, tierSegments(32, 16, 8), tierSegments(24, 12, 4)), mats.black)
  head.add(core)
  const barrel = new THREE.Mesh(tierCylinderGeometry(radius * 0.34, radius * 0.4, radius * 0.22, 32, 12, 8), mats.darkSteel)
  barrel.position.y = -radius * 0.65
  head.add(barrel)
  const lens = new THREE.Mesh(tierCylinderGeometry(radius * 0.25, radius * 0.25, 0.008, 32, 12, 8), mats.tintedGlass)
  lens.position.y = -radius * 0.77
  head.add(lens)
  // A separate material keeps the shell smoky without tinting station glazing.
  const smoke = mats.tintedGlass.clone()
  smoke.color.setHex(0x505960)
  smoke.opacity = 0.32
  smoke.depthWrite = false
  const shell = new THREE.Mesh(new THREE.SphereGeometry(radius, tierSegments(40, 20, 8), tierSegments(24, 12, 4), 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), smoke)
  shell.rotation.x = Math.PI / 2
  shell.position.set(x, y, z)
  g.add(shell)
  if (!isLowDetail()) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.008, tierSegments(8, 6, 4), tierSegments(40, 20, 8)), mats.steel)
    rim.position.set(x, y, z)
    g.add(rim)
  }
}

/** 球机: substantial mounting arm, tapered white housing and suspended dark globe. */
function buildPtz(mats: ModelMaterials, ceiling = 3, isPost = false): THREE.Group {
  const g = new THREE.Group()
  const low = isLowDetail(), high = isHighDetail()
  // The white housing and its globe ride **just under** the surface, so the plate stays on that
  // surface and the arm is the short reach down to the head.
  const headZ = ceiling - CCTV_HANG - 0.15
  const colTop = ceiling - 0.004
  const ptzPlateClear = isPost ? 0 : CEILING_MOUNT_CLEARANCE
  const ptzPlateH = 0.04 - ptzPlateClear
  slab(g, mats.white, 0.18, 0.07, ceiling - ptzPlateClear - ptzPlateH / 2, 0.16, 0.18, ptzPlateH)
  slab(g, mats.white, 0.18, 0.07, (headZ + 0.19 + colTop) / 2, 0.1, 0.12, colTop - (headZ + 0.19))
  slab(g, mats.white, 0.065, 0.07, headZ + 0.17, 0.31, 0.12, 0.09)
  housing(g, mats.white, 0.115, 0.115, 0.1, -0.04, 0, headZ + 0.135)
  housing(g, mats.darkSteel, 0.116, 0.116, 0.012, -0.04, 0, headZ + 0.084)
  housing(g, mats.white, 0.116, 0.175, 0.19, -0.04, 0, headZ - 0.015)
  housing(g, mats.black, 0.175, 0.175, 0.012, -0.04, 0, headZ - 0.112)
  cameraDome(g, mats, 0.158, -0.04, 0, headZ - 0.12)

  if (!low) {
    // Hanging-column & cantilever-arm mechanical hardware (bolted ceiling flange, stepped collars,
    // bolted clevis saddle + cross-bolt on top of the cantilever arm, side inspection cover + cable gland).
    const hw = new DisplayFrameHardware()
    const armTop = headZ + 0.215
    if (!isPost) {
      if (high) {
        // 4 stainless anchor bolts under the 0.16 x 0.18 ceiling plate.
        for (const sx of [-0.056, 0.056]) {
          for (const sy of [-0.064, 0.064]) {
            hw.cyl('steel', 0.18 + sx, 0.07 + sy, ceiling - 0.042, 0.0085, 0.004, 'z', 8)
            hw.cyl('steel', 0.18 + sx, 0.07 + sy, ceiling - 0.047, 0.0058, 0.008, 'z', 6)
          }
        }
      }
      // Upper stepped stainless mounting collar wrapping the 0.10 x 0.12 vertical column.
      hw.box('steel', 0.18, 0.07, ceiling - 0.048, 0.124, 0.144, 0.016)
      if (high) {
        for (const sy of [-0.074, 0.074]) {
          hw.cyl('steel', 0.18, 0.07 + sy, ceiling - 0.048, 0.0052, 0.008, 'y', 6)
        }
      }
    }
    // Bolted base saddle + twin clevis ears + cross-bolt clamping column to cantilever arm top.
    hw.box('steel', 0.18, 0.07, armTop + 0.007, 0.132, 0.148, 0.014)
    if (high) {
      for (const sx of [-0.052, 0.052]) {
        for (const sy of [-0.058, 0.058]) {
          hw.cyl('steel', 0.18 + sx, 0.07 + sy, armTop + 0.017, 0.0045, 0.006, 'z', 6)
        }
      }
    }
    for (const sy of [-0.066, 0.066]) {
      hw.box('steel', 0.18, 0.07 + sy, armTop + 0.030, 0.114, 0.009, 0.032)
    }
    if (high) hw.cyl('steel', 0.18, 0.07, armTop + 0.031, 0.0062, 0.156, 'y', 6)
    hw.box('steel', 0.18, 0.07, armTop + 0.053, 0.118, 0.138, 0.011)
    // Rear cantilever-arm wiring inspection access cover + conduit cable gland.
    hw.faceBox('black', '+y', 0.05, 0.130, headZ + 0.17, 0, 0, 0.0014, 0.112, 0.054, 0.0028)
    hw.faceBox('darkSteel', '+y', 0.05, 0.130, headZ + 0.17, 0, 0, 0.0026, 0.102, 0.044, 0.0026)
    for (const sx of [-0.038, 0.038]) {
      hw.screw('+y', 0.05 + sx, 0.1338, headZ + 0.17, 0.0034, 0.0018)
    }
    if (high) hw.cableGland('+x', 0.220, 0.07, headZ + 0.17, 0.009, 0.011)
    // Bolted stainless collar ring wrapping the PTZ pendant below its top cap (zero coplanar overlap).
    hw.cyl('steel', -0.04, 0, headZ + 0.168, 0.123, 0.014, 'z', 14)
    if (high) {
      for (const [dx, dy, axis] of [
        [-0.125, 0, 'x'],
        [0.125, 0, 'x'],
        [0, -0.125, 'y'],
        [0, 0.125, 'y'],
      ] as const) {
        hw.cyl('darkSteel', -0.04 + dx, dy, headZ + 0.168, 0.0042, 0.007, axis, 6)
      }
    }
    hw.flush(g, { darkSteel: mats.darkSteel, steel: mats.steel, black: mats.black }, { prefix: 'cctv-ptz-pole-hardware' })
  }
  return g
}

/** 半球机: low circular base bolted flush to the slab, with a compact glass dome. */
function buildDome(mats: ModelMaterials, ceiling = 3): THREE.Group {
  const g = new THREE.Group()
  // The dome bolts **flush** to the surface it hangs under — the one 监控 that is not on a stem,
  // so it rides at the line rather than a metre below it.
  const e = ceiling - 3
  const domeBaseH = 0.06 - CEILING_MOUNT_CLEARANCE
  housing(g, mats.white, 0.165, 0.165, domeBaseH, 0, 0, 3 - CEILING_MOUNT_CLEARANCE - domeBaseH / 2 + e)
  housing(g, mats.steel, 0.166, 0.166, 0.008, 0, 0, 2.937 + e)
  housing(g, mats.white, 0.165, 0.145, 0.085, 0, 0, 2.892 + e)
  housing(g, mats.white, 0.145, 0.132, 0.022, 0, 0, 2.84 + e)
  cameraDome(g, mats, 0.123, 0, 0, 2.827 + e)
  // Recessed fasteners on opposite sides of the underside ring.
  if (isHighDetail()) {
    for (const x of [-0.137, 0.137]) housing(g, mats.darkSteel, 0.009, 0.009, 0.006, x, 0, 2.846 + e)
  }
  return g
}

/** Ground-standing camera: the 4 m guidepost height, with the PTZ below its top arm. */
function buildPost(mats: ModelMaterials): THREE.Group {
  const g = buildPtz(mats, 4, true)
  const low = isLowDetail(), high = isHighDetail()
  slab(g, mats.darkSteel, 0.18, 0.07, 0.06, 0.38, 0.38, 0.12).name = 'cctv-post-base'
  housing(g, mats.steel, 0.065, 0.085, 3.84, 0.18, 0.07, 2.04)
  if (!low) {
    // Ground flange anchor bolts, tapered base collar, post handhole hatch, and upper arm clamp collar.
    const hw = new DisplayFrameHardware()
    hw.box('steel', 0.18, 0.07, 0.128, 0.30, 0.30, 0.016)
    hw.cyl('steel', 0.18, 0.07, 0.148, 0.100, 0.026, 'z', 12)
    if (high) {
      for (const sx of [-0.115, 0.115]) {
        for (const sy of [-0.115, 0.115]) {
          hw.cyl('steel', 0.18 + sx, 0.07 + sy, 0.138, 0.014, 0.005, 'z', 8)
          hw.cyl('steel', 0.18 + sx, 0.07 + sy, 0.146, 0.0095, 0.012, 'z', 6)
        }
      }
    }
    // Upper pole-to-cantilever-arm bolted clamp collar (z = 3.755).
    hw.cyl('steel', 0.18, 0.07, 3.742, 0.078, 0.026, 'z', 10)
    if (high) {
      for (const sx of [-0.082, 0.082]) {
        hw.cyl('steel', 0.18 + sx, 0.07, 3.742, 0.006, 0.010, 'x', 6)
      }
    }
    // Recessed electrical handhole service door near the lower post shaft.
    hw.accessHatch('-y', 0.18, -0.012, 0.72, 0.068, 0.22, {
      hingeSide: 'left',
      hinges: 2,
      locks: 1,
      proud: 0.0045,
    })
    hw.flush(g, { darkSteel: mats.darkSteel, steel: mats.steel, black: mats.black }, { prefix: 'cctv-post-hardware' })
  }
  return g
}

export class CctvModel extends PieceBuilder {
  readonly kind = 'cctv'
  build(mod: Extract<Module, { type: 'cctv' }>): THREE.Group {
    const mats = this.ctx.mats
    const ceiling = modelCeilingLocal(this.ctx, mod)
    const model = mod.cfg.variant === 'post' ? buildPost(mats) : mod.cfg.variant === 'ptz' ? buildPtz(mats, ceiling) : mod.cfg.variant === 'dome' ? buildDome(mats, ceiling) : buildCctv(mats, ceiling, this.ctx.preview)
    return placeLocal(model, mod)
  }
}

