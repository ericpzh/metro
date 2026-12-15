import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, tierBeamGeometry, tierBoxGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'
import type { NoiseBarrierCaps } from '../../../sim/noiseBarriers.ts'

/** Fit the barrier bays around their posts and the bridge gantries (§5.4). */
export function buildBridgeNoiseBarrier(
  g: THREE.Group,
  mats: ModelMaterials,
  width: number,
  y: number,
  top: number,
  catenary: boolean,
  neighborPosts: readonly { x: number; y: number }[] = [],
  caps: Partial<NoiseBarrierCaps> = {},
): void {
  const base = 0.5
  const height = top - base
  const middle = base + height * 2 / 3
  const halfPost = 0.06
  const railHeight = 0.08
  // Transparent pane edges expose even opposing faces at an exact butt joint.
  // Leave a 3 mm glazing clearance inside the opaque frame on every edge.
  const glazingClearance = 0.003
  const hw = new DisplayFrameHardware()
  const add = (name: string, mat: THREE.Material, x: number, z: number, w: number, depth: number, h: number): void => {
    const geo = name === 'top-rail'
      ? tierBeamGeometry(w, depth, h, 'x')
      : name === 'post'
        ? tierBoxGeometry(w, depth, h)
        : tierPanelGeometry(w, depth, h, 'y')
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    mesh.name = `bridge-barrier-${name}`
    g.add(mesh)
  }
  const minX = -0.5
  const maxX = width - 0.5

  const bay = (start: number, end: number): void => {
    if (end <= start) return
    const x = (start + end) / 2
    const w = end - start
    // Panels stop at the rail faces. Continuous panels used to share their
    // end faces with the frames, while rails shared side/top faces with posts.
    const lowerTop = middle - railHeight / 2
    const lowerH = lowerTop - base
    const glassBottom = middle + railHeight / 2 + glazingClearance
    const glassTop = top - railHeight - glazingClearance
    const glassH = glassTop - glassBottom
    add('lower-panel', mats.white, x, (base + lowerTop) / 2, w, 0.08, lowerH)
    if (w > glazingClearance * 2) {
      add('glass', mats.glass, x, (glassBottom + glassTop) / 2, w - glazingClearance * 2, 0.08, glassH)
    }
    add('middle-rail', mats.steel, x, middle, w, halfPost * 2, railHeight)
    add('top-rail', mats.steel, x, top - railHeight / 2, w, halfPost * 2, railHeight)

    const touchesPostStart = start > minX + 1e-4
    const touchesPostEnd = end < maxX - 1e-4

    // Lower acoustic cassette detailing: modular horizontal louver shadow grooves,
    // aluminum drip lips, bottom sill kick-trim, and EPDM post-slot gaskets.
    if (atLeastBalanced() && w > 0.04) {
      // Bottom sill kick-trim flanking both sides of the lower panel (strictly outside y ± 0.04,
      // zero coplanar overlap with panel ends/bottom, and clear of post base flanges at |y| >= 0.047).
      for (const side of [-1, 1]) {
        hw.box('darkSteel', x, y + side * 0.043, base + 0.020, w, 0.006, 0.040)
        if (isHighDetail()) hw.box('black', x, y + side * 0.042, base + 0.042, w, 0.004, 0.006)
      }
      if (isHighDetail()) {
        // Horizontal acoustic absorption cassette seams every ~0.48 m.
        const cassetteCount = Math.max(2, Math.round(lowerH / 0.48))
        const cassettePitch = lowerH / cassetteCount
        for (let i = 1; i < cassetteCount; i++) {
          const gz = base + i * cassettePitch
          for (const face of ['-y', '+y'] as const) {
            const fy = y + (face === '-y' ? -0.04 : 0.04)
            hw.seam(face, x, fy, gz, w, 0.012, 0.003)
            hw.faceBox('darkSteel', face, x, fy, gz + 0.011, 0, 0, 0.0024, w, 0.008, 0.0048)
          }
        }
        // Subtle vertical shadow seams on wide 1.88 m bridge bays so panels read as 0.94 m modules.
        if (w > 1.2) {
          for (const face of ['-y', '+y'] as const) {
            const fy = y + (face === '-y' ? -0.04 : 0.04)
            hw.seam(face, x, fy, (base + lowerTop) / 2, 0.010, lowerH - 0.045, 0.0028)
          }
        }
      }
      // Vertical EPDM rubber slot gaskets where the cassette inserts into the H-post channels.
      if (w > 0.14) {
        if (touchesPostStart) hw.box('black', start + 0.007, y, (base + lowerTop) / 2, 0.014, 0.088, lowerH)
        if (touchesPostEnd) hw.box('black', end - 0.007, y, (base + lowerTop) / 2, 0.014, 0.088, lowerH)
      }
    }

    // Upper acoustic glass glazing gaskets & stainless glass-retention clamp clips.
    if (atLeastBalanced() && w > 0.06 && glassH > 0.08) {
      const gasketH = 0.018
      // Top & bottom EPDM rubber glazing channels wrapping the glass perimeter (proud 7 mm, zero z-fighting).
      hw.box('black', x, y, middle + railHeight / 2 + gasketH / 2, w, 0.094, gasketH)
      hw.box('black', x, y, top - railHeight - gasketH / 2, w, 0.094, gasketH)
      if (w > 0.14) {
        if (touchesPostStart) hw.box('black', start + 0.007, y, (glassBottom + glassTop) / 2, 0.014, 0.092, glassH)
        if (touchesPostEnd) hw.box('black', end - 0.007, y, (glassBottom + glassTop) / 2, 0.014, 0.092, glassH)
      }
      if (isHighDetail()) {
        // Bolted stainless glass-retention pressure clips along middle & top rails.
        const clipXs: number[] = []
        if (w < 0.7) {
          clipXs.push(x)
        } else {
          const clipCount = Math.max(2, Math.round(w / 0.72))
          for (let i = 0; i < clipCount; i++) {
            clipXs.push(start + ((i + 0.5) / clipCount) * w)
          }
        }
        for (const cx of clipXs) {
          for (const face of ['-y', '+y'] as const) {
            const fy = y + (face === '-y' ? -0.047 : 0.047)
            for (const cz of [middle + railHeight / 2 + 0.016, top - railHeight - 0.016]) {
              hw.faceBox('darkSteel', face, cx, fy, cz, 0, 0, 0.005, 0.056, 0.036, 0.010)
              hw.screw(face, cx, fy + (face === '-y' ? -0.010 : 0.010), cz, 0.005, 0.003)
            }
          }
        }
      }
    }

    // Middle transom & top rail architectural reveal grooves, side crown trim, and bolted post splice plates.
    if (atLeastBalanced() && w > 0.04) {
      const topRailMidZ = top - railHeight / 2
      // Twin side anodized crown trim strips flanking the top rail (flush at z = top, zero coplanar overlap).
      for (const side of [-1, 1]) {
        hw.box('darkSteel', x, y + side * (halfPost + 0.004), top - 0.008, w, 0.008, 0.016)
      }
      if (isHighDetail()) {
        for (const face of ['-y', '+y'] as const) {
          const fy = y + (face === '-y' ? -halfPost : halfPost)
          hw.seam(face, x, fy, middle, w, 0.010, 0.003)
          hw.seam(face, x, fy, topRailMidZ, w, 0.010, 0.003)
        }
        if (w > 0.16) {
          const spliceEnds: number[] = []
          if (touchesPostStart) spliceEnds.push(start + 0.024)
          if (touchesPostEnd) spliceEnds.push(end - 0.024)
          for (const sx of spliceEnds) {
            for (const face of ['-y', '+y'] as const) {
              const fy = y + (face === '-y' ? -halfPost : halfPost)
              for (const rz of [middle, topRailMidZ]) {
                hw.faceBox('darkSteel', face, sx, fy, rz, 0, 0, 0.004, 0.036, railHeight - 0.010, 0.008)
                for (const dz of [-0.018, 0.018]) {
                  hw.screw(face, sx, fy + (face === '-y' ? -0.008 : 0.008), rz + dz, 0.0045, 0.0028)
                }
              }
            }
          }
        }
      }
    }
  }

  const addPost = (x: number): void => {
    add('post', mats.steel, x, base + height / 2, halfPost * 2, halfPost * 2, height)
    if (!atLeastBalanced()) return

    // Structural H-beam post detailing: web shadow channels, vertical flange ribs,
    // bolted twin-flange baseplate with 4 anchor bolts + gussets, transom cleats, & top cap.
    const baseX0 = Math.max(minX, x - 0.110)
    const baseX1 = Math.min(maxX, x + 0.110)
    const baseW = baseX1 - baseX0
    const baseCX = (baseX0 + baseX1) / 2
    // Twin front/back anchor flange shoes strictly outside the `y ± 0.045` lower panel/trim.
    for (const side of [-1, 1]) {
      hw.box('darkSteel', baseCX, y + side * 0.060, base + 0.012, baseW, 0.026, 0.024)
      if (isHighDetail()) {
        // Welded gusset ribs tying the baseplate flange into the H-beam column flange.
        for (const gx of [-0.048, 0.048]) {
          if (x + gx - 0.007 >= minX && x + gx + 0.007 <= maxX) {
            hw.box('darkSteel', x + gx, y + side * 0.066, base + 0.072, 0.014, 0.014, 0.096)
          }
        }
        // 2 stainless hex anchor bolts + washers per flange side (4 total).
        for (const bx of [-0.086, 0.086]) {
          if (x + bx >= baseX0 + 0.012 && x + bx <= baseX1 - 0.012) {
            hw.cyl('steel', x + bx, y + side * 0.060, base + 0.027, 0.011, 0.006, 'z', 8)
            hw.cyl('steel', x + bx, y + side * 0.060, base + 0.035, 0.0075, 0.010, 'z', 6)
          }
        }
      }
    }

    // Recessed H-beam web channel + proud outer flange ribs along `-y` and `+y` faces.
    const webZ0 = base + 0.125
    const webZ1 = top - 0.024
    if (webZ1 > webZ0 + 0.10) {
      const webMid = (webZ0 + webZ1) / 2
      const webH = webZ1 - webZ0
      const cleatX0 = Math.max(minX, x - 0.062)
      const cleatX1 = Math.min(maxX, x + 0.062)
      const cleatW = cleatX1 - cleatX0
      const cleatCX = (cleatX0 + cleatX1) / 2
      for (const face of ['-y', '+y'] as const) {
        const fy = y + (face === '-y' ? -halfPost : halfPost)
        hw.faceBox('black', face, x, fy, webMid, 0, 0, 0.0020, 0.072, webH, 0.0040)
        if (isHighDetail()) {
          for (const fx of [-0.048, 0.048]) {
            hw.faceBox('darkSteel', face, x, fy, webMid, fx, 0, 0.0038, 0.024, webH, 0.0076)
          }
          // Horizontal stiffener plates & bolted cleats at middle transom and top rail junctions (strictly <= top).
          for (const rz of [middle, top - railHeight / 2]) {
            hw.faceBox('darkSteel', face, cleatCX, fy, rz, 0, 0, 0.0050, cleatW, railHeight, 0.010)
            for (const bx of [-0.042, 0.042]) {
              hw.screw(face, x + bx, fy + (face === '-y' ? -0.010 : 0.010), rz, 0.005, 0.003)
            }
          }
        }
      }
    }

    // Stepped 4-sided top weather collar strictly outside the ±0.06 post faces (flush at z = top, zero coplanar overlap).
    const colX0 = Math.max(minX, x - halfPost - 0.010)
    const colX1 = Math.min(maxX, x + halfPost + 0.010)
    const blkX0 = Math.max(minX, x - halfPost - 0.006)
    const blkX1 = Math.min(maxX, x + halfPost + 0.006)
    for (const side of [-1, 1]) {
      hw.box('darkSteel', (colX0 + colX1) / 2, y + side * (halfPost + 0.005), top - 0.010, colX1 - colX0, 0.010, 0.020)
      if (isHighDetail()) {
        if (side < 0 ? x - halfPost - 0.010 >= minX - 1e-6 : x + halfPost + 0.010 <= maxX + 1e-6) {
          hw.box('darkSteel', x + side * (halfPost + 0.005), y, top - 0.010, 0.010, halfPost * 2, 0.020)
        }
        hw.box('black', (blkX0 + blkX1) / 2, y + side * (halfPost + 0.003), top - 0.023, blkX1 - blkX0, 0.006, 0.006)
        if (side < 0 ? x - halfPost - 0.006 >= minX - 1e-6 : x + halfPost + 0.006 <= maxX + 1e-6) {
          hw.box('black', x + side * (halfPost + 0.003), y, top - 0.023, 0.006, halfPost * 2, 0.006)
        }
      }
    }
  }

  const externalCuts = neighborPosts.filter(post => Math.abs(post.y - y) < halfPost * 2 - 1e-6)
    .map(post => ({ start: post.x - halfPost, end: post.x + halfPost }))
  const cuts = [...externalCuts]
  for (let x = 0; x < width; x += 2) {
    const gantry = catenary && x % 8 === 0
    if (!gantry && externalCuts.some(cut => cut.start < x + halfPost && cut.end > x - halfPost)) continue
    cuts.push({ start: x - halfPost, end: x + halfPost })
    // The gantry supplies the upright at this position; every surrounding
    // frame and panel also stops at its faces rather than passing through it.
    if (!gantry) addPost(x)
  }
  const addEndCap = (x: number): void => {
    if (cuts.some(cut => cut.start < x + halfPost - 1e-6 && cut.end > x - halfPost + 1e-6)) return
    cuts.push({ start: x - halfPost, end: x + halfPost })
    addPost(x)
  }
  if (caps.start) addEndCap(minX + halfPost)
  if (caps.end) addEndCap(maxX - halfPost)
  // A platform end gantry may straddle the module seam. Clip every barrier
  // component against its footprint just as we do for our own uprights.
  let start = minX
  const end = maxX
  for (const cut of cuts.sort((a, b) => a.start - b.start)) {
    if (cut.end <= start || cut.start >= end) continue
    bay(start, Math.min(end, cut.start))
    start = Math.min(end, Math.max(start, cut.end))
  }
  bay(start, end)
  hw.flush(g, {
    darkSteel: mats.darkSteel ?? mats.steel,
    steel: mats.steel,
    black: mats.black ?? mats.darkSteel ?? mats.steel,
  }, { prefix: 'bridge-barrier-hardware' })
}
