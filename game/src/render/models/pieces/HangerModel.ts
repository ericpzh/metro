import * as THREE from 'three'
import { atLeastBalanced, isHighDetail, tierPanelGeometry, tierRodGeometry } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder } from '../PieceBuilder.ts'
import { HANGER_BAR_TOP, HANGER_BAR_DEPTH, HANGER_POST_BAR_TOP, HANGER_POST_WIDTH, HANGER_POST_OFFSET, hangerCells, hangerPostLocalX, hangerRoofZ } from '../../../sim/hangers.ts'
import type { HangerModule } from '../../../sim/hangers.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

export class HangerModel extends PieceBuilder {
  readonly kind = 'hanger'

  build(mod: HangerModule): THREE.Group {
    const group = new THREE.Group()
    const steel = this.ctx.mats.steel
    const darkSteel = this.ctx.mats.darkSteel ?? steel
    const black = this.ctx.mats.black ?? darkSteel
    const centre = (mod.w - 1) / 2
    const barTop = mod.cfg.mount === 'roof' ? HANGER_BAR_TOP : HANGER_POST_BAR_TOP
    const barBottom = barTop - HANGER_BAR_DEPTH
    const barMidZ = barTop - HANGER_BAR_DEPTH / 2
    const barLeft = -0.5
    const barRight = mod.w - 0.5

    // Core structural crossbar (canonical dimensions preserved for Low LOD & tests).
    const bar = new THREE.Mesh(tierRodGeometry(mod.w, HANGER_BAR_DEPTH, HANGER_BAR_DEPTH, 'x'), steel)
    bar.position.set(centre, 0, barMidZ)
    bar.name = 'hanger-bar'
    group.add(bar)

    const hw = new DisplayFrameHardware()

    if (atLeastBalanced()) {
      // 1. Horizontal crossbar structural detailing: top proud cap flange, side bottom flange rails
      //    (zero coplanar overlap with `hanger-bar`), front/rear T-slot cable channels, bolted end-cap
      //    closure plates (covering ±0.536 m so end-cell TV/sign plates bolt cleanly underneath without
      //    overhang), bay splice flanges, and top inspection covers.
      const flangeLen = mod.w
      // Top & bottom side flange rails hug the beam sides cleanly flush at barTop & barBottom
      // and terminate at barLeft/barRight where the bolted end-cap collars begin (zero overlap).
      for (const sy of [-(HANGER_BAR_DEPTH / 2 + 0.005), HANGER_BAR_DEPTH / 2 + 0.005]) {
        hw.box('steel', centre, sy, barTop - 0.007, flangeLen, 0.010, 0.014)
        hw.box('steel', centre, sy, barBottom + 0.007, flangeLen, 0.010, 0.014)
      }
      if (isHighDetail()) {
        for (const face of ['-y', '+y'] as const) {
          const fy = face === '-y' ? -HANGER_BAR_DEPTH / 2 : HANGER_BAR_DEPTH / 2
          hw.seam(face, centre, fy, barMidZ, mod.w - 0.02, 0.024, 0.0030)
          hw.faceBox('darkSteel', face, centre, fy, barTop - 0.022, 0, 0, 0.0025, mod.w - 0.01, 0.010, 0.005)
          hw.faceBox('darkSteel', face, centre, fy, barBottom + 0.022, 0, 0, 0.0025, mod.w - 0.01, 0.010, 0.005)
        }
      }

      // Heavy bolted end-cap closure plates on both ends of the crossbar (x = -0.50 and w - 0.50).
      for (const [endX, face, sign] of [[barLeft, '-x', -1], [barRight, '+x', 1]] as const) {
        hw.box('darkSteel', endX + sign * 0.014, 0, barMidZ, 0.028, HANGER_BAR_DEPTH + 0.020, HANGER_BAR_DEPTH)
        if (isHighDetail()) {
          hw.faceBox('black', face, endX + sign * 0.028, 0, barMidZ, 0, 0, 0.0015, HANGER_BAR_DEPTH + 0.004, HANGER_BAR_DEPTH - 0.014, 0.003)
          hw.box('steel', endX + sign * 0.032, 0, barMidZ, 0.008, HANGER_BAR_DEPTH - 0.004, HANGER_BAR_DEPTH - 0.020)
          for (const sy of [-0.072, 0.072]) {
            for (const sz of [-0.062, 0.062]) {
              hw.screw(face, endX + sign * 0.036, sy, barMidZ + sz, 0.0055, 0.0032)
            }
          }
        }
      }

      if (isHighDetail()) {
        // Structural bolted splice flanges every 2 m along the crossbar span.
        for (let sx = 1.5; sx < mod.w - 1.0; sx += 2) {
          hw.box('black', sx, 0, barMidZ, 0.004, HANGER_BAR_DEPTH + 0.022, HANGER_BAR_DEPTH - 0.002)
          for (const dx of [-0.011, 0.011]) {
            hw.box('darkSteel', sx + dx, 0, barMidZ, 0.018, HANGER_BAR_DEPTH + 0.024, HANGER_BAR_DEPTH - 0.002)
          }
          for (const face of ['-y', '+y'] as const) {
            const fy = face === '-y' ? -(HANGER_BAR_DEPTH / 2 + 0.012) : (HANGER_BAR_DEPTH / 2 + 0.012)
            for (const dx of [-0.011, 0.011]) {
              for (const sz of [-0.056, 0.056]) {
                hw.screw(face, sx + dx, fy, barMidZ + sz, 0.0048, 0.0024)
              }
            }
          }
        }

        // Top wiring inspection covers seated cleanly on the beam top between suspension/post zones.
        const coverXs = mod.cfg.mount === 'post'
          ? [0.5, mod.w - 1.5]
          : Array.from({ length: Math.max(0, mod.w - 2) }, (_, i) => i + 1)
        for (const cx of coverXs) {
          hw.faceBox('black', '+z', cx, 0, barTop, 0, 0, 0.0012, 0.34, 0.128, 0.0024)
          hw.faceBox('darkSteel', '+z', cx, 0, barTop, 0, 0, 0.0024, 0.328, 0.116, 0.0028)
          for (const dx of [-0.140, 0.140]) {
            for (const dy of [-0.040, 0.040]) {
              hw.screw('+z', cx + dx, dy, barTop + 0.0038, 0.0040, 0.0018)
            }
          }
        }
      }
    }

    if (mod.cfg.mount === 'post') {
      const postX = hangerPostLocalX(mod)
      const post = new THREE.Mesh(tierRodGeometry(HANGER_POST_WIDTH, HANGER_POST_WIDTH, HANGER_POST_BAR_TOP, 'z'), steel)
      post.position.set(postX, HANGER_POST_OFFSET, HANGER_POST_BAR_TOP / 2)
      post.name = 'hanger-post'
      group.add(post)
      const base = new THREE.Mesh(tierPanelGeometry(0.36, 0.36, 0.05, 'z', undefined, 1), steel)
      base.position.set(postX, HANGER_POST_OFFSET, 0.025)
      base.name = 'hanger-base'
      group.add(base)

      if (atLeastBalanced()) {
        // Post baseplate stepped collar, 4 anchor bolts + washers, and 4 triangular/stepped gussets.
        const py = HANGER_POST_OFFSET
        hw.box('darkSteel', postX, py, 0.055, 0.28, 0.28, 0.012)
        hw.box('darkSteel', postX, py, 0.088, HANGER_POST_WIDTH + 0.036, HANGER_POST_WIDTH + 0.036, 0.054)
        if (isHighDetail()) {
          for (const sx of [-0.138, 0.138]) {
            for (const sy of [-0.138, 0.138]) {
              hw.cyl('steel', postX + sx, py + sy, 0.053, 0.014, 0.006, 'z', 8)
              hw.cyl('steel', postX + sx, py + sy, 0.062, 0.0095, 0.012, 'z', 6)
            }
          }
        }
        // 4 stepped gusset stiffener ribs bridging post onto baseplate.
        for (const s of [-1, 1]) {
          hw.box('darkSteel', postX + s * 0.125, py, 0.11, 0.07, 0.018, 0.12)
          hw.box('darkSteel', postX, py + s * 0.125, 0.11, 0.018, 0.07, 0.12)
        }
        if (isHighDetail()) {
          // Post vertical shadow reveals + lower rear electrical handhole access hatch + nameplate.
          const postHalf = HANGER_POST_WIDTH / 2
          for (const face of ['-x', '+x'] as const) {
            const fx = postX + (face === '-x' ? -postHalf : postHalf)
            hw.seam(face, fx, py, 1.50, 0.016, HANGER_POST_BAR_TOP - 0.34, 0.0028)
          }
          hw.accessHatch('+y', postX, py + postHalf, 0.72, 0.11, 0.26, {
            hingeSide: 'left',
            hinges: 2,
            locks: 1,
            proud: 0.0045,
          })
          hw.nameplate('+y', postX, py + postHalf, 1.02, 0.072, 0.044, 0.0026)
        }

        // Upper post-to-beam cantilever gusset brackets, wrap collar, and top cap plate.
        for (const sx of [-0.102, 0.102]) {
          hw.box('darkSteel', postX + sx, 0.085, barMidZ - 0.055, 0.016, 0.19, 0.14)
          if (isHighDetail()) {
            hw.screw(sx < 0 ? '-x' : '+x', postX + sx + (sx < 0 ? -0.008 : 0.008), 0.14, barMidZ - 0.06, 0.0052, 0.0030)
            hw.screw(sx < 0 ? '-x' : '+x', postX + sx + (sx < 0 ? -0.008 : 0.008), 0.02, barMidZ - 0.02, 0.0052, 0.0030)
          }
        }
        hw.box('darkSteel', postX, py, barBottom - 0.085, HANGER_POST_WIDTH + 0.032, HANGER_POST_WIDTH + 0.032, 0.036)
        hw.box('darkSteel', postX, py, barTop - 0.003, HANGER_POST_WIDTH + 0.040, HANGER_POST_WIDTH + 0.040, 0.014)
        if (isHighDetail()) {
          for (const sx of [-0.072, 0.072]) {
            for (const sy of [-0.072, 0.072]) {
              hw.screw('+z', postX + sx, py + sy, barTop + 0.004, 0.0045, 0.0020)
            }
          }
        }
      }
    } else {
      const run = hangerCells(mod)
      for (const index of [0, mod.w - 1]) {
        const [x, y] = run[index]!
        const roof = hangerRoofZ(this.ctx.data.cells, this.ctx.data.modules, mod, x, y) ?? mod.z + 5
        const height = Math.max(0, roof - (mod.z + 1 + barTop))
        const rodHeight = Math.max(0, height - CEILING_MOUNT_CLEARANCE - 0.001)
        if (rodHeight > 0) {
          const rod = new THREE.Mesh(tierRodGeometry(0.08, 0.08, rodHeight, 'z'), steel)
          rod.position.set(index, 0, barTop + rodHeight / 2)
          rod.name = 'hanger-suspension'
          group.add(rod)
        }
        if (!atLeastBalanced()) continue
        // Bolted saddle + twin clevis ears + cross-bolt + hex locknut cleanly seated ON TOP of
        // the crossbar (z >= barTop) clamping the 0.08 m suspension rod — replacing bare clamp slab.
        hw.box('darkSteel', index, 0, barTop + 0.009, 0.24, 0.24, 0.018)
        if (isHighDetail()) {
          for (const sx of [-0.086, 0.086]) {
            for (const sy of [-0.086, 0.086]) {
              hw.cyl('steel', index + sx, sy, barTop + 0.020, 0.010, 0.004, 'z', 8)
              hw.cyl('steel', index + sx, sy, barTop + 0.025, 0.0068, 0.008, 'z', 6)
            }
          }
        }
        // Twin side saddle cheek plates gripping down over the beam's upper flange.
        for (const sy of [-(HANGER_BAR_DEPTH / 2 + 0.012), HANGER_BAR_DEPTH / 2 + 0.012]) {
          hw.box('darkSteel', index, sy, barTop - 0.028, 0.18, 0.010, 0.072)
          if (isHighDetail()) {
            for (const sx of [-0.056, 0.056]) {
              hw.screw(sy < 0 ? '-y' : '+y', index + sx, sy + (sy < 0 ? -0.005 : 0.005), barTop - 0.036, 0.0052, 0.0028)
            }
          }
        }
        if (height > 0.06) {
          // Twin clevis ears + steel cross-bolt + upper hex locknut right above the saddle.
          for (const sy of [-0.048, 0.048]) {
            hw.box('darkSteel', index, sy, barTop + 0.044, 0.104, 0.014, 0.052)
          }
          if (isHighDetail()) {
            hw.cyl('steel', index, 0, barTop + 0.045, 0.009, 0.128, 'y', 6)
            hw.cyl('steel', index, 0, barTop + 0.080, 0.062, 0.016, 'z', 6)
          }
        }
        // Upper roof/ceiling mounting flange plate + 4 anchor bolts + retaining collar.
        if (height > 0.14) {
          const topZ = barTop + height
          const plateH = 0.033 - CEILING_MOUNT_CLEARANCE
          hw.box('darkSteel', index, 0, topZ - CEILING_MOUNT_CLEARANCE - plateH / 2, 0.26, 0.26, plateH)
          if (isHighDetail()) {
            for (const sx of [-0.092, 0.092]) {
              for (const sy of [-0.092, 0.092]) {
                hw.cyl('steel', index + sx, sy, topZ - 0.035, 0.011, 0.005, 'z', 8)
                hw.cyl('steel', index + sx, sy, topZ - 0.041, 0.0075, 0.010, 'z', 6)
              }
            }
            hw.cyl('darkSteel', index, 0, topZ - 0.044, 0.072, 0.022, 'z', 8)
            hw.cyl('steel', index, 0, topZ - 0.060, 0.062, 0.014, 'z', 6)
          }
        }
        // Mid-rod machined turnbuckle coupler sleeve + jam nuts on taller drops.
        if (isHighDetail() && height >= 0.85) {
          const midRodZ = barTop + height * 0.5
          hw.cyl('darkSteel', index, 0, midRodZ, 0.060, 0.090, 'z', 6)
          for (const dz of [-0.054, 0.054]) {
            hw.cyl('steel', index, 0, midRodZ + dz, 0.056, 0.014, 'z', 6)
          }
        }
      }
    }

    hw.flush(group, { darkSteel, steel, black }, { prefix: 'hanger-hardware' })
    return this.placeLocal(group, mod)
  }
}
