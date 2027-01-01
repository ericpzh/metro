import * as THREE from 'three'
import { PieceBuilder, finishSlab } from '../PieceBuilder.ts'
import { buildStationRoof } from './StationRoof.ts'
import { roofSection, DEFAULT_ROOF_FINISH, ROOF_THICKNESS, TRUSS_ROOF_BASE, TRUSS_ROOF_EAVE, TRUSS_ROOF_SKIN, TRUSS_ROOF_CHORD, trussRoofRidge, CANOPY_ROOF_DROP, CANOPY_POST_RADIUS, canopyPosts } from '../../../sim/structures.ts'
import { finishBaseId } from '../../../sim/finishes.ts'
import type { Module } from '../../../sim/types.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierCylinderGeometry } from '../tierGeometry.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

type Point = [number, number, number]

/** Drop end-cap faces of a BoxGeometry finishSlab along `axis` in Low detail (8 tris). */
function trimEndCaps(mesh: THREE.Mesh, axis: 'x' | 'y' | 'z'): void {
  const index = mesh.geometry.index
  if (!index) return
  const offset = axis === 'x' ? 0 : axis === 'y' ? 12 : 24
  const arr = index.array
  mesh.geometry.setIndex([...arr.slice(0, offset), ...arr.slice(offset + 12)])
  mesh.geometry.clearGroups()
}

/** Keep only the broad ±z faces of a thin roof sheet in Low detail (4 tris). */
function trimToZFaces(mesh: THREE.Mesh): void {
  const index = mesh.geometry.index
  if (!index) return
  mesh.geometry.setIndex(Array.from(index.array.slice(24, 36)))
  mesh.geometry.clearGroups()
}

/** One structural member between two points, kept within the module footprint. */
function member(group: THREE.Group, mat: THREE.Material, a: Point, b: Point, width: number): void {
  const start = new THREE.Vector3(...a)
  const end = new THREE.Vector3(...b)
  const direction = end.clone().sub(start)
  const mesh = finishSlab(group, mat, 0, 0, 0, width, direction.length(), width)
  if (isLowDetail()) trimEndCaps(mesh, 'y')
  mesh.position.copy(start.add(end).multiplyScalar(0.5))
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  mesh.name = [direction.x, direction.y, direction.z].filter(value => Math.abs(value) > 1e-6).length > 1 ? 'roof-web-diagonal' : 'roof-web-post'
}

export class RoofModel extends PieceBuilder {
  readonly kind = 'roof'

  build(mod: Extract<Module, { type: 'roof' }>): THREE.Group {
    const group = new THREE.Group()
    // The finish brush paints the roof sheets; the supporting truss stays steel.
    const finishId = mod.cfg.finish ?? DEFAULT_ROOF_FINISH
    const isRoofTiles = finishBaseId(finishId) === 'roof.tile'
    const mat = this.ctx.finish(finishId)
    const metal = this.ctx.mats?.steel
    const darkSteel = this.ctx.mats?.darkSteel ?? metal
    const black = this.ctx.mats?.black ?? darkSteel

    if (!mod.cfg.variant) {
      const z = mod.cfg.plateSnap === 'lower'
        ? -0.875
        : mod.cfg.plateSnap === 'upper' ? -0.125 : TRUSS_ROOF_BASE + ROOF_THICKNESS / 2
      const bottomFinishId = mod.cfg.bottomFinish ?? finishId
      const bottomMat = bottomFinishId === finishId ? mat : this.ctx.finish(bottomFinishId)
      const cx = (mod.w - 1) / 2
      const cy = (mod.d - 1) / 2
      if (bottomMat === mat) {
        finishSlab(group, mat, cx, cy, z, mod.w, mod.d, ROOF_THICKNESS)
      } else {
        // Split top+sides and -z underside into two single-material meshes so both
        // participate in equipment batching without a multi-material array.
        const topSlab = finishSlab(group, mat, cx, cy, z, mod.w, mod.d, ROOF_THICKNESS)
        const topIdx = topSlab.geometry.index
        if (topIdx) {
          topSlab.geometry.setIndex(Array.from(topIdx.array.slice(0, 30)))
          topSlab.geometry.clearGroups()
        }
        const botSlab = finishSlab(group, bottomMat, cx, cy, z, mod.w, mod.d, ROOF_THICKNESS)
        const botIdx = botSlab.geometry.index
        if (botIdx) {
          botSlab.geometry.setIndex(Array.from(botIdx.array.slice(30, 36)))
          botSlab.geometry.clearGroups()
        }
        botSlab.name = 'roof-flat-bottom'
      }
      // Modular ceiling/roof tile perimeter trim, expansion reveal grooves, and soffit fasteners
      // strictly inside the canonical `w × d` tile footprint (adjacent tiles butt cleanly).
      // Translucent drag/hover previews skip sub-centimetre soffit hardware so large 10k-tile
      // thin-roof drags stay 12 tris/tile (1 draw per bucket) instead of 476 tris/tile (4 draws).
      if (atLeastBalanced() && !this.ctx.preview && metal) {
        const hw = new DisplayFrameHardware()
        const zTop = z + ROOF_THICKNESS / 2
        const zBot = z - ROOF_THICKNESS / 2
        // Underside architectural soffit panel framing + corner anchor fasteners per 1 m bay.
        for (let ix = 0; ix < mod.w; ix++) {
          for (let iy = 0; iy < mod.d; iy++) {
            hw.faceBox('darkSteel', '-z', ix, iy, zBot, 0, 0.456, 0.0014, 0.924, 0.016, 0.0028)
            hw.faceBox('darkSteel', '-z', ix, iy, zBot, 0, -0.456, 0.0014, 0.924, 0.016, 0.0028)
            hw.faceBox('darkSteel', '-z', ix, iy, zBot, -0.456, 0, 0.0014, 0.016, 0.896, 0.0028)
            hw.faceBox('darkSteel', '-z', ix, iy, zBot, 0.456, 0, 0.0014, 0.016, 0.896, 0.0028)
            if (isHighDetail()) {
              hw.faceBox('black', '-z', ix, iy, zBot, 0, 0.482, 0.0010, 0.964, 0.012, 0.0020)
              hw.faceBox('black', '-z', ix, iy, zBot, 0, -0.482, 0.0010, 0.964, 0.012, 0.0020)
              hw.faceBox('black', '-z', ix, iy, zBot, -0.482, 0, 0.0010, 0.012, 0.952, 0.0020)
              hw.faceBox('black', '-z', ix, iy, zBot, 0.482, 0, 0.0010, 0.012, 0.952, 0.0020)
              for (const sx of [-0.425, 0.425]) {
                for (const sy of [-0.425, 0.425]) {
                  hw.screw('-z', ix + sx, iy + sy, zBot, 0.0055, 0.0016)
                }
              }
              // Top weather-flashing perimeter expansion reveal seam.
              hw.faceBox('black', '+z', ix, iy, zTop, 0, 0.484, 0.0008, 0.968, 0.010, 0.0016)
              hw.faceBox('black', '+z', ix, iy, zTop, 0, -0.484, 0.0008, 0.968, 0.010, 0.0016)
              hw.faceBox('black', '+z', ix, iy, zTop, -0.484, 0, 0.0008, 0.010, 0.958, 0.0016)
              hw.faceBox('black', '+z', ix, iy, zTop, 0.484, 0, 0.0008, 0.010, 0.958, 0.0016)
            }
          }
        }
        hw.flush(group, { darkSteel, steel: metal, black }, { prefix: 'roof-flat-hardware' })
      }
      return this.placeLocal(group, mod)
    }

    const section = roofSection(mod.cfg.variant)
    if (section) {
      buildStationRoof(group, section, mod.cfg.variant, mod.w, mod.d, mat, this.ctx.mats, this.detail)
      return this.placeLocal(group, mod)
    }

    const length = mod.w
    const width = mod.d
    const centreX = (length - 1) / 2
    const crestY = (width - 1) / 2
    const eaveY = width - 0.5
    const canopy = mod.cfg.variant === 'canopy'
    const drop = canopy ? CANOPY_ROOF_DROP : 0
    const ridgeZ = trussRoofRidge(width) - drop
    const roofThickness = TRUSS_ROOF_SKIN
    const upper = (y: number): number => ridgeZ - (ridgeZ - (TRUSS_ROOF_EAVE - drop)) * Math.abs(y - crestY) / (width / 2)
    const lowerZ = TRUSS_ROOF_BASE + TRUSS_ROOF_CHORD / 2
    // Full-length chords meet the next dragged bay at the shared block edge (§4.1).
    const longitudinal = (y: number, z: number, thickness: number, name: string): void => {
      if (name === 'roof-purlin' && isLowDetail()) return
      const beam = finishSlab(group, metal, centreX, y, z, length, thickness, thickness)
      beam.name = name
      if (isLowDetail()) trimEndCaps(beam, 'x')
    }

    const hw = new DisplayFrameHardware()

    // A shallow pitched shell: two continuous sheet runs, with the crest along X.
    // The eaves sit just inside the footprint after the sheets are tilted.
    for (const side of [-1, 1]) {
      const y0 = side < 0 ? -0.48 : crestY
      const y1 = side < 0 ? crestY : eaveY - 0.02
      const z0 = upper(y0)
      const z1 = upper(y1)
      const angle = Math.atan2(z1 - z0, y1 - y0)
      const slopeLen = Math.hypot(y1 - y0, z1 - z0)
      const sheetMidY = (y0 + y1) / 2
      const sheetMidZ = (z0 + z1) / 2 + roofThickness - roofThickness * Math.cos(angle) / 2
      // The tilted skin's highest corner finishes exactly at the five-metre cap.
      const sheet = finishSlab(group, mat, centreX, sheetMidY, sheetMidZ, length, slopeLen, roofThickness)
      if (isLowDetail()) trimToZFaces(sheet)
      sheet.rotation.x = angle

      if (!atLeastBalanced()) continue

      // Standing-seam metal roof ribs every 0.5 m along X (inset from bay ends so dragged bays
      // align evenly without duplicate ribs at shared seams) + underside ceiling liner seams.
      const nx = 0
      const ny = -Math.sin(angle)
      const nz = Math.cos(angle)
      const ribLen = Math.max(0.2, slopeLen - 0.14)
      // Shift rib slightly toward the eave so it stops cleanly beneath the ridge cap flashing.
      const eaveShift = side < 0 ? -0.04 : 0.04
      const ribY = sheetMidY + eaveShift * Math.cos(angle) + ny * (roofThickness / 2 + 0.011)
      const ribZ = sheetMidZ + eaveShift * Math.sin(angle) + nz * (roofThickness / 2 + 0.011)
      const botSeamY = sheetMidY - ny * (roofThickness / 2 + 0.002)
      const botSeamZ = sheetMidZ - nz * (roofThickness / 2 + 0.002)
      for (let rx = -0.25; rx < length - 0.5; rx += 0.5) {
        if (!isRoofTiles) {
          hw.box('darkSteel', rx + nx, ribY, ribZ, 0.024, ribLen, 0.024, angle, 0, 0)
          if (isHighDetail()) hw.box('steel', rx + nx, ribY + ny * 0.013, ribZ + nz * 0.013, 0.030, ribLen, 0.006, angle, 0, 0)
        }
        if (isHighDetail() && Math.abs((rx + 0.25) % 1) < 0.01) {
          hw.box('black', rx, botSeamY, botSeamZ, 0.012, slopeLen - 0.08, 0.005, angle, 0, 0)
        }
      }

      // Stepped aluminum eave fascia & integrated box-gutter trim along the outer eave edge
      // (kept strictly above the tilted sheet's lower eave corner so canonical bounds stay intact).
      const eaveEdgeY = side < 0 ? -0.476 : eaveY - 0.024
      const eaveEdgeZ = upper(eaveEdgeY) + roofThickness * 0.58
      hw.box('darkSteel', centreX, eaveEdgeY, eaveEdgeZ, length, 0.034, 0.112)
      if (isHighDetail()) {
        hw.box('steel', centreX, eaveEdgeY + side * 0.018, eaveEdgeZ + 0.044, length, 0.010, 0.024)
        hw.box('black', centreX, eaveEdgeY - side * 0.018, eaveEdgeZ - 0.042, length, 0.012, 0.014)
        // Fascia splice clips every 1 m along the eave.
        for (let fx = 0; fx < length; fx += 1) {
          hw.box('steel', fx, eaveEdgeY + side * 0.020, eaveEdgeZ, 0.042, 0.008, 0.102)
        }
      }
    }

    if (atLeastBalanced()) {
      // Continuous bolted ridge cap flashing crowning the crest seam (strictly <= ridgeZ + skin).
      const capZ = ridgeZ + roofThickness - 0.016
      hw.box('darkSteel', centreX, crestY, capZ, length, 0.22, 0.018)
      hw.box('steel', centreX, crestY, capZ + 0.010, length, 0.14, 0.006)
      if (isHighDetail()) {
        for (const sy of [-0.114, 0.114]) {
          hw.box('black', centreX, crestY + sy, capZ - 0.004, length, 0.010, 0.014)
        }
        for (let rx = 0; rx < length; rx += 1) {
          for (const sy of [-0.075, 0.075]) {
            hw.cyl('steel', rx, crestY + sy, capZ + 0.013, 0.007, 0.005, 'z', 6)
          }
        }
      }
    }

    // The standalone pitched shell is the finished roof sheets plus its standing-seam/ridge/eave detailing.
    if (mod.cfg.variant === 'shell') {
      hw.flush(group, { darkSteel, steel: metal, black }, { prefix: 'roof-shell-hardware' })
      return this.placeLocal(group, mod)
    }

    // Purlins follow the central crest immediately below the shared roof skin.
    if (atLeastBalanced()) {
      for (let y = 0; y < width; y += 1) {
        const pz = upper(y) - 0.1
        longitudinal(y, pz, 0.11, 'roof-purlin')
        if (isHighDetail()) {
          // Bolted steel Z-clip purlin cleats every 1 m along each purlin.
          for (let x = 0; x < length; x += 1) {
            hw.box('darkSteel', x, y, pz, 0.046, 0.132, 0.128)
            for (const sy of [-0.068, 0.068]) {
              hw.cyl('steel', x, y + sy, pz, 0.007, 0.008, 'y', 6)
            }
          }
        }
      }
    }

    if (canopy) {
      // Two symmetric rows at every width; the open ground has no chords or diagonal webs.
      for (const { x, y, height } of canopyPosts(mod)) {
        const geometry = tierCylinderGeometry(CANOPY_POST_RADIUS, CANOPY_POST_RADIUS, height, 24, 12, 3, true)
        geometry.rotateX(Math.PI / 2)
        const post = new THREE.Mesh(geometry, metal)
        post.name = 'canopy-post'
        post.position.set(x, y, height / 2)
        group.add(post)

        if (!atLeastBalanced()) continue
        // Bolted baseplate, 4 anchor bolts + washers, stepped collar, 4 gusset fins,
        // lower access hatch, and upper bolted spider capital bracket on every canopy post.
        hw.box('darkSteel', x, y, 0.016, 0.30, 0.30, 0.032)
        if (isHighDetail()) {
          hw.cyl('darkSteel', x, y, 0.056, CANOPY_POST_RADIUS + 0.026, 0.052, 'z', 24)
          hw.cyl('black', x, y, 0.086, CANOPY_POST_RADIUS + 0.012, 0.010, 'z', 24)
          for (const sx of [-0.114, 0.114]) {
            for (const sy of [-0.114, 0.114]) {
              hw.cyl('steel', x + sx, y + sy, 0.035, 0.013, 0.006, 'z', 8)
              hw.cyl('steel', x + sx, y + sy, 0.044, 0.009, 0.012, 'z', 6)
            }
          }
          for (const s of [-1, 1]) {
            hw.box('darkSteel', x + s * 0.114, y, 0.092, 0.056, 0.016, 0.12)
            hw.box('darkSteel', x, y + s * 0.114, 0.092, 0.016, 0.056, 0.12)
          }
          // Subtle mid-shaft architectural collar ring + lower handhole cover on -y face.
          if (height > 1.8) {
            hw.cyl('darkSteel', x, y, height * 0.55, CANOPY_POST_RADIUS + 0.012, 0.028, 'z', 24)
            hw.cyl('black', x, y, height * 0.55, CANOPY_POST_RADIUS + 0.014, 0.006, 'z', 24)
            // Lower electrical handhole cover solidly embedded into the curved Ø 0.18 m post.
            hw.box('black', x, y - CANOPY_POST_RADIUS + 0.006, 0.65, 0.086, 0.018, 0.186)
            hw.box('darkSteel', x, y - CANOPY_POST_RADIUS - 0.004, 0.65, 0.076, 0.004, 0.176)
            for (const sz of [-0.072, 0.072]) {
              hw.screw('-y', x, y - CANOPY_POST_RADIUS - 0.006, 0.65 + sz, 0.0038, 0.0020)
            }
          }
        }
        // Upper capital spider flange + 4 downward bolts + twin side gusset fins.
        if (height > 0.35) {
          hw.box('darkSteel', x, y, height - 0.014, 0.24, 0.24, 0.024)
          if (isHighDetail()) {
            hw.cyl('darkSteel', x, y, height - 0.044, CANOPY_POST_RADIUS + 0.022, 0.040, 'z', 24)
            for (const sx of [-0.086, 0.086]) {
              for (const sy of [-0.086, 0.086]) {
                hw.cyl('steel', x + sx, y + sy, height - 0.032, 0.009, 0.012, 'z', 6)
              }
            }
            for (const s of [-1, 1]) {
              hw.box('darkSteel', x + s * 0.100, y, height - 0.076, 0.048, 0.016, 0.10)
            }
          }
        }
      }
      hw.flush(group, { darkSteel, steel: metal, black }, { prefix: 'roof-canopy-hardware' })
      return this.placeLocal(group, mod)
    }

    /** Bolted gusset node sleeve + hex bolts along a heavy bottom chord (strictly >= TRUSS_ROOF_BASE). */
    const chordNode = (x: number, y: number): void => {
      if (!atLeastBalanced()) return
      hw.box('darkSteel', x, y, lowerZ + 0.010, 0.28, TRUSS_ROOF_CHORD + 0.036, TRUSS_ROOF_CHORD + 0.016)
      if (!isHighDetail()) return
      for (const face of ['-y', '+y'] as const) {
        const fy = y + (face === '-y' ? -(TRUSS_ROOF_CHORD / 2 + 0.018) : (TRUSS_ROOF_CHORD / 2 + 0.018))
        for (const dx of [-0.095, 0.095]) {
          for (const dz of [-0.140, 0.145]) {
            hw.screw(face, x + dx, fy, lowerZ + dz, 0.008, 0.0045)
          }
        }
      }
    }

    /** Bolted chord splice flanges every 2 m + recessed longitudinal groove on a bottom chord. */
    const chordDetailing = (y: number): void => {
      if (!isHighDetail()) return
      for (let sx = 1.5; sx < length - 0.8; sx += 2) {
        hw.box('black', sx, y, lowerZ + 0.012, 0.008, TRUSS_ROOF_CHORD + 0.042, TRUSS_ROOF_CHORD + 0.020)
        for (const dx of [-0.016, 0.016]) {
          hw.box('darkSteel', sx + dx, y, lowerZ + 0.012, 0.024, TRUSS_ROOF_CHORD + 0.050, TRUSS_ROOF_CHORD + 0.022)
        }
        for (const face of ['-y', '+y'] as const) {
          const fy = y + (face === '-y' ? -(TRUSS_ROOF_CHORD / 2 + 0.025) : (TRUSS_ROOF_CHORD / 2 + 0.025))
          for (const dx of [-0.016, 0.016]) {
            for (const dz of [-0.135, 0, 0.140]) {
              hw.screw(face, sx + dx, fy, lowerZ + dz, 0.007, 0.0040)
            }
          }
        }
      }
      // Recessed longitudinal groove along both sides of the heavy 0.40 m bottom chord.
      for (const face of ['-y', '+y'] as const) {
        const fy = y + (face === '-y' ? -TRUSS_ROOF_CHORD / 2 : TRUSS_ROOF_CHORD / 2)
        hw.seam(face, centreX, fy, lowerZ, length - 0.04, 0.026, 0.004)
      }
    }

    const lowDiagonals: Array<[Point, Point, number]> = []
    const addWeb = (a: Point, b: Point, thick: number): void => {
      if (!isLowDetail()) {
        member(group, metal, a, b, thick)
        return
      }
      const axes = [b[0] - a[0], b[1] - a[1], b[2] - a[2]].filter(v => Math.abs(v) > 1e-6).length
      if (axes > 1) lowDiagonals.push([a, b, thick])
    }

    if (mod.cfg.variant === 'tapered-truss') {
      // A closed triangular web: internal ribs and end ties carry the shell
      // into the heavy central chord without adding walls or a second bottom rail.
      longitudinal(crestY, lowerZ, TRUSS_ROOF_CHORD, 'roof-bottom-chord')
      chordDetailing(crestY)
      // Mirror alternate ribs to halve the web density while retaining both outer edges.
      const ribYs: number[] = []
      for (let y = 0; y < width / 2; y += 2) ribYs.push(y, width - 1 - y)
      for (let x = 0; x < length; x += 1) {
        chordNode(x, crestY)
        addWeb([x, crestY, lowerZ], [x, crestY, ridgeZ - 0.12], 0.14)
        // Upper ridge gusset hub where crown post & eave ties converge.
        if (isHighDetail()) hw.box('darkSteel', x, crestY, ridgeZ - 0.16, 0.20, 0.22, 0.14)
        for (const y of ribYs) {
          addWeb([x, crestY, lowerZ], [x, y, upper(y) - 0.12], 0.12)
          if (x < length - 1) addWeb([x, crestY, lowerZ], [x + 1, y, upper(y) - 0.12], 0.1)
          if (isHighDetail()) hw.box('darkSteel', x, y, upper(y) - 0.15, 0.18, 0.16, 0.12)
        }
        for (const y of [0, width - 1]) {
          addWeb([x, y, upper(y) - 0.12], [x, crestY, ridgeZ - 0.12], 0.14)
        }
      }
    } else {
      // The original open web is turned ninety degrees: its triangular runs
      // now follow the crest, with one run roughly every four metres across.
      const trussYs = new Set<number>([0, width - 1])
      for (let y = 4; y < width - 1; y += 4) trussYs.add(y)
      for (const y of trussYs) {
        longitudinal(y, lowerZ, TRUSS_ROOF_CHORD, 'roof-bottom-chord')
        chordDetailing(y)
        for (let x = 0; x < length; x += 1) {
          chordNode(x, y)
          addWeb([x, y, lowerZ], [x, y, upper(y) - 0.12], 0.1)
          if (x < length - 1) addWeb([x, y, lowerZ], [x + 1, y, upper(y) - 0.12], 0.09)
          if (isHighDetail()) {
            // Upper web-to-purlin gusset plate + twin cross-bolts.
            hw.box('darkSteel', x, y, upper(y) - 0.15, 0.20, 0.14, 0.12)
            for (const sy of [-0.074, 0.074]) {
              hw.cyl('steel', x, y + sy, upper(y) - 0.15, 0.008, 0.010, 'y', 6)
            }
          }
        }
      }
    }

    if (isLowDetail() && lowDiagonals.length > 0) {
      const count = Math.min(mod.cfg.variant === 'tapered-truss' ? 4 : 1, lowDiagonals.length)
      for (let i = 0; i < count; i++) {
        const [a, b, thick] = lowDiagonals[Math.floor(i * lowDiagonals.length / count)]!
        member(group, metal, a, b, thick)
      }
    }
    hw.flush(group, { darkSteel, steel: metal, black }, { prefix: 'roof-truss-hardware' })
    return this.placeLocal(group, mod)
  }
}
