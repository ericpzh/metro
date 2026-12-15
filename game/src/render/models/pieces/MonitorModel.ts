import * as THREE from 'three'
import { planarArtworkDetail } from '../../planarArtworkDetail.ts'
import { isHighDetail, isLowDetail, tierPanelGeometry, tierRodGeometry } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, modelCeilingLocal, ownedMaterial, slab, plate, placeLocal } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { rotateLocal } from '../../../sim/track.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

/** The cabinet's centre, in metres, below the surface a ceiling-mounted 显示器 hangs from. */
const MONITOR_HANG = 0.9

/** Decorative platform views, drawn as flat ink so they need no extra scene cameras. */
export class MonitorModel extends PieceBuilder {
  readonly kind = 'monitor'
  build(mod: Extract<Module, { type: 'monitor' }>): THREE.Group {
    const g = new THREE.Group()
    const wall = mod.cfg.mount === 'wall'
    const width = wall ? 3 : 0.96
    const height = wall ? 2 : 0.72
    // The **ceiling** cabinet rides just under the surface it hangs from (`hangCeilingLocal`): the
    // slab over its cell, or the line the player aimed at — its own 0.9 m of rod. The **wall** one
    // is bolted at eye height, exactly as it always was.
    const ceiling = modelCeilingLocal(this.ctx, mod)
    const z = wall ? 1.5 : ceiling - MONITOR_HANG
    const y = wall ? -0.40 : 0
    const mats = this.ctx.mats
    const low = isLowDetail(), high = isHighDetail()
    const hw = low ? null : new DisplayFrameHardware()
    if (wall) {
      // Inset the rear dark chassis by 14 mm on all four outer edges so side maintenance hatches,
      // barrel hinges, pull handles, cooling louvers, and cable glands tuck strictly inside the
      // exact 3.00 x 2.00 m outer bezel envelope.
      slab(g, mats.darkSteel, 0, -0.402, z, width - 0.028, 0.172, height - 0.028)

      if (hw) {
        const halfW = width / 2 // 1.500
        const halfH = height / 2 // 1.000
        const chassisHalfW = halfW - 0.014 // 1.486
        const chassisHalfH = halfH - 0.014 // 0.986
        const frameY0 = -0.318
        const frameY1 = -0.286
        const frameD = frameY1 - frameY0
        const frameMidY = (frameY0 + frameY1) / 2
        const railT = 0.020 // strictly outside the 2.96 x 1.96 live CCTV quad & pane centers

        // 1. Exact 3.00 x 2.00 m outer stepped industrial video-wall bezel surround.
        hw.box('darkSteel', 0, frameMidY, z + halfH - railT / 2, width, frameD, railT)
        hw.box('darkSteel', 0, frameMidY, z - halfH + railT / 2, width, frameD, railT)
        for (const sx of [-1, 1]) {
          hw.box('darkSteel', sx * (halfW - railT / 2), frameMidY, z, railT, frameD, height - railT * 2)
        }
        // Brushed stainless front accent chamfer trim inlaid along the outer bezel face.
        hw.box('steel', 0, frameY1 - 0.002, z + halfH - 0.005, width - 0.010, 0.004, 0.006)
        hw.box('steel', 0, frameY1 - 0.002, z - halfH + 0.005, width - 0.010, 0.004, 0.006)
        for (const sx of [-1, 1]) {
          hw.box('steel', sx * (halfW - 0.005), frameY1 - 0.002, z, 0.006, 0.004, height - 0.018)
        }
        // Recessed dark inner screen gasket ring sitting strictly behind the -0.293/-0.291 live screen.
        hw.box('black', 0, -0.299, z + halfH - railT - 0.002, width - railT * 2, 0.008, 0.004)
        hw.box('black', 0, -0.299, z - halfH + railT + 0.002, width - railT * 2, 0.008, 0.004)
        for (const sx of [-1, 1]) {
          hw.box('black', sx * (halfW - railT - 0.002), -0.299, z, 0.004, 0.008, height - railT * 2 - 0.008)
        }

        // Corner & modular grid bezel screws + miter/splice seams (kept strictly inside ±1.500 x [0.500, 2.500]).
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            hw.screw('+y', sx * (halfW - 0.010), frameY1, z + sz * (halfH - 0.010), 0.0042, 0.0020)
            hw.faceBox('black', '+y', sx * (halfW - railT), frameY1, z + sz * (halfH - railT / 2), 0, 0, 0.0007, 0.0024, railT - 0.002, 0.0014)
          }
        }
        for (const colX of [-0.50, 0.50]) {
          for (const sz of [-1, 1]) {
            hw.faceBox('black', '+y', colX, frameY1, z + sz * (halfH - railT / 2), 0, 0, 0.0007, 0.0026, railT - 0.002, 0.0014)
            hw.screw('+y', colX + 0.032, frameY1, z + sz * (halfH - 0.010), 0.0038, 0.0018)
            hw.screw('+y', colX - 0.032, frameY1, z + sz * (halfH - 0.010), 0.0038, 0.0018)
          }
          // Modular 3-column parting grooves across top and bottom rear chassis.
          hw.seam('+z', colX, -0.402, z + chassisHalfH, 0.005, 0.158)
          hw.seam('-z', colX, -0.402, z - chassisHalfH, 0.005, 0.158)
        }
        for (const rowZ of [z - 0.50, z, z + 0.50]) {
          for (const sx of [-1, 1]) {
            hw.faceBox('black', '+y', sx * (halfW - railT / 2), frameY1, rowZ, 0, 0, 0.0007, railT - 0.002, 0.0026, 0.0014)
            hw.screw('+y', sx * (halfW - 0.010), frameY1, rowZ + 0.028, 0.0038, 0.0018)
            hw.seam(sx < 0 ? '-x' : '+x', sx * chassisHalfW, -0.402, rowZ, 0.158, 0.005)
          }
        }
        // Lower-right compact OSD button bar inlaid into bottom outer bezel rail (below ledGreen at z=0.54).
        if (high) {
          hw.faceBox('black', '+y', 1.24, frameY1, z - halfH + 0.010, 0, 0, 0.0009, 0.24, 0.011, 0.0018)
          for (let b = 0; b < 5; b++) {
            hw.faceBox('steel', '+y', 1.15 + b * 0.044, frameY1, z - halfH + 0.010, 0, 0, 0.0021, 0.016, 0.006, 0.0016)
          }
        }

        // 2. Per-column top exhaust & bottom intake cooling louver banks + bottom conduit cable-entry bay.
        for (const colX of [-1.0, 0, 1.0]) {
          hw.louverBank('+z', colX, -0.402, z + chassisHalfH, 0.68, 0.108, high ? 6 : 2, { orient: 'horizontal', proud: 0.0055 })
          hw.louverBank('-z', colX, -0.402, z - chassisHalfH, 0.68, 0.108, high ? 6 : 2, { orient: 'horizontal', proud: 0.0055 })
        }
        // Recessed underside conduit glands tucked between column 2 and column 3 intake banks (z >= 0.501).
        if (high) {
          for (const gx of [0.43, 0.50, 0.57]) {
            hw.cableGland('-z', gx, -0.430, z - chassisHalfH, 0.011, 0.0065)
          }
        }

        // 3. Left & right side hinged controller/PSU access hatches, cooling louvers, and rating plate.
        for (const side of [-1, 1]) {
          const face = side < 0 ? '-x' : '+x'
          const fx = side * chassisHalfW
          hw.accessHatch(face, fx, -0.404, z - 0.25, 0.112, 0.40, {
            hingeSide: 'left',
            hinges: 2,
            locks: 1,
            proud: 0.0046,
            pullHandle: true,
          })
          hw.louverBank(face, fx, -0.404, z + 0.25, 0.110, 0.36, high ? 9 : 3, { orient: 'horizontal', proud: 0.0048 })
          hw.louverBank(face, fx, -0.404, z + 0.74, 0.110, 0.32, high ? 8 : 3, { orient: 'horizontal', proud: 0.0048 })
          hw.louverBank(face, fx, -0.404, z - 0.74, 0.110, 0.32, high ? 8 : 3, { orient: 'horizontal', proud: 0.0048 })
        }
        if (high) hw.nameplate('+x', chassisHalfW, -0.404, z + 0.50 - 0.06, 0.088, 0.056, 0.0026)

        // 4. Rear Unistrut wall-mount channel rails & bolted standoff cleats touching wall flush at y = -0.500.
        for (const rz of [z - 0.72, z + 0.72]) {
          hw.box('steel', 0, -0.494, rz, width - 0.06, 0.012, 0.056)
          hw.box('darkSteel', 0, -0.494, rz, width - 0.14, 0.013, 0.018)
          if (high) {
            for (const bx of [-1.45, 0, 1.45]) {
              hw.cyl('steel', bx, -0.484, rz, 0.007, 0.008, 'y', 6)
            }
          }
        }
        hw.flush(g, { darkSteel: mats.darkSteel, steel: mats.steel, black: mats.black }, { prefix: 'monitor-wall-frame' })
      }
    } else {
      const housing = new THREE.Mesh(tierPanelGeometry(width, 0.18, height, 'y'), mats.darkSteel)
      housing.position.set(0, y, z)
      g.add(housing)
      const top = z + height / 2
      const bot = z - height / 2
      const halfW = width / 2 // 0.48
      const halfD = 0.09
      for (const x of [-0.30, 0.30]) {
        const rodTop = ceiling - 0.004
        const rod = new THREE.Mesh(tierRodGeometry(0.035, 0.035, rodTop - top, 'z'), mats.steel)
        rod.position.set(x, y, (top + rodTop) / 2)
        g.add(rod)
        if (!low) {
          const plateH = 0.04 - CEILING_MOUNT_CLEARANCE
          slab(g, mats.darkSteel, x, y, ceiling - CEILING_MOUNT_CLEARANCE - plateH / 2, 0.12, 0.12, plateH)
          hw!.ceilingMountHardware(x, y, ceiling, 0.12, 0.12, 0.04, 0.035, top, 'steel')
        }
      }

      if (hw) {
        // 1. Stepped front bezel frame strictly outside the 0.80 x 0.54 screen & notched around ledGreen.
        hw.frameBezelWithMiters('-y', 0, -halfD, z, width - 0.16, height - 0.18, 0.08, 0.09, 0.0095, {
          railBucket: 'darkSteel',
          gasketWidth: 0.010,
          gasketProud: 0.0046,
          outerInset: 0.004,
          bottomNotchX: [0.395, 0.460],
          screwRadius: 0.0048,
        })
        // Subtle top anti-glare brow visor / sunhood over the CCTV monitor face.
        hw.box('darkSteel', 0, -halfD - 0.021, top - 0.006, width - 0.008, 0.042, 0.012)
        hw.box('steel', 0, -halfD - 0.041, top - 0.006, width - 0.016, 0.004, 0.006)
        for (const sx of [-1, 1]) {
          hw.box('darkSteel', sx * (halfW - 0.008), -halfD - 0.015, top - 0.038, 0.008, 0.030, 0.054)
        }
        // Recessed status LED pocket + 5 micro OSD buttons + brushed-steel lower-left badge.
        hw.faceBox('black', '-y', 0.43, -halfD, bot + 0.040, 0, 0, 0.0018, 0.056, 0.034, 0.0036)
        if (high) {
          hw.faceBox('black', '-y', 0.25, -halfD, bot + 0.044, 0, 0, 0.0098, 0.19, 0.018, 0.0018)
          for (let b = 0; b < 5; b++) {
            hw.faceBox('steel', '-y', 0.175 + b * 0.037, -halfD, bot + 0.044, 0, 0, 0.0112, 0.015, 0.009, 0.0018)
          }
        }
        hw.faceBox('steel', '-y', -0.30, -halfD, bot + 0.044, 0, 0, 0.0102, 0.13, 0.020, 0.0020)

        // 2. Continuous clamshell parting seam around top, bottom, left, and right walls at y = +0.014.
        hw.seam('+z', 0, 0.014, top, width - 0.012, 0.0045)
        hw.seam('-z', 0, 0.014, bot, width - 0.012, 0.0045)
        hw.seam('-x', -halfW, 0.014, z, 0.0045, height - 0.012)
        hw.seam('+x', halfW, 0.014, z, 0.0045, height - 0.012)

        // 3. Top, bottom, and side cooling louvers + underside release latches & cable grommet.
        hw.louverBank('+z', 0, 0.014, top, 0.40, 0.092, high ? 5 : 2, { orient: 'horizontal', proud: 0.0048 })
        hw.louverBank('-z', 0, 0.014, bot, 0.48, 0.092, high ? 5 : 2, { orient: 'horizontal', proud: 0.0048 })
        for (const lx of [-0.32, 0.32]) {
          hw.camLock('-z', lx, -0.020, bot, 0.0080, 0.0030)
        }
        for (const side of [-1, 1]) {
          const face = side < 0 ? '-x' : '+x'
          const fx = side * halfW
          hw.louverBank(face, fx, 0.014, z + 0.03, 0.112, 0.36, high ? 9 : 3, { orient: 'horizontal', proud: 0.0048 })
          for (const sz of [-0.28, 0.28]) {
            hw.screw(face, fx, -0.042, z + sz, 0.0045, 0.0024)
            hw.screw(face, fx, 0.056, z + sz, 0.0045, 0.0024)
          }
        }

        // 4. Rear maintenance access hatch, vertical louver grille, conduit bay, and nameplate (+y = +0.090).
        hw.accessHatch('+y', -0.10, halfD, z - 0.03, 0.42, 0.38, {
          hingeSide: 'left',
          hinges: 2,
          locks: 2,
          proud: 0.0052,
          pullHandle: true,
          stiffener: true,
        })
        hw.louverBank('+y', 0.29, halfD, z - 0.03, 0.22, 0.36, high ? 9 : 3, { orient: 'horizontal', proud: 0.0050 })
        if (high) {
          hw.nameplate('+y', 0.29, halfD, z + 0.24, 0.18, 0.08, 0.0028)
          // Upper-left recessed BNC / PoE / power conduit entry bay.
          hw.faceBox('black', '+y', -0.14, halfD, z + 0.24, 0, 0, 0.0018, 0.24, 0.096, 0.0036)
          hw.faceBox('darkSteel', '+y', -0.14, halfD, z + 0.24, 0, 0, 0.0028, 0.224, 0.080, 0.0022)
          hw.cableGland('+y', -0.20, halfD + 0.0038, z + 0.24, 0.010, 0.009)
          hw.cableGland('+y', -0.13, halfD + 0.0038, z + 0.24, 0.010, 0.009)
          hw.screw('+y', -0.06, halfD + 0.0038, z + 0.24, 0.0046, 0.0024)
        }
        for (const sx of [-0.43, 0.43]) {
          for (const sz of [-0.31, 0.31]) {
            hw.screw('+y', sx, halfD, z + sz, 0.0050, 0.0026)
          }
        }

        hw.flush(g, { darkSteel: mats.darkSteel, steel: mats.steel, black: mats.black }, { prefix: 'monitor-ceiling-frame' })
      }
    }
    const ink = (colour: number, depthWrite = false) => ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ color: colour, depthWrite }))
    const screenBg = ink(0x080c12, true), floor = ink(0xb9cbca), track = ink(0x354950), rail = ink(0x8bd4dc)
    const wallInk = ink(0x729994), passenger = ink(0x415666)
    const count = wall ? 3 : 1
    const rows = wall ? 4 : 1
    const paneW = wall ? 1 : width - 0.16
    const paneH = wall ? 0.5 : height - 0.18
    for (let i = 0; i < count * rows; i++) {
      const x = wall ? -width / 2 + 0.5 + (i % count) : 0
      const screenZ = wall ? z + height / 2 - 0.25 - Math.floor(i / count) * 0.5 : z
      const view = new THREE.Group()
      view.name = `monitor-view-${i}`
      // Screen planes stand clear of the housing; local -y is the viewing face.
      plate(view, wall ? screenBg : floor, paneW, paneH, x, y - 0.095, screenZ, 0)
      let inkLayer = 0
      // Keep all flat graphics on one plane, but draw them in a stable order
      // without depth writes. Nested dashboard layers used to z-fight in perspective.
      const inkOrder = (_hint: number) => ++inkLayer
      const polygon = (material: THREE.Material, points: number[][], depth: number) => {
        const shape = new THREE.Shape()
        points.forEach(([px, pz], j) => j ? shape.lineTo(px! * paneW, pz! * paneH) : shape.moveTo(px! * paneW, pz! * paneH))
        shape.closePath()
        const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material)
        mesh.rotation.x = Math.PI / 2
        mesh.position.set(x, y - 0.105, screenZ)
        mesh.renderOrder = inkOrder(depth)
        view.add(mesh)
      }
      const bar = (material: THREE.Material, cx: number, cz: number, w: number, h: number, depth = 0.099) => {
        const shape = plate(view, material, w * paneW, h * paneH, x + cx * paneW, y - 0.105, screenZ + cz * paneH, 0)
        shape.renderOrder = inkOrder(depth)
      }
      const trackScene = (flip: number) => {
        polygon(track, [[flip * 0.05, -0.5], [flip * 0.5, -0.5], [flip * 0.15, 0.5], [flip * 0.06, 0.5]], 0.097)
        for (const offset of [0.08, 0.29]) polygon(rail, [[flip * offset, -0.5], [flip * (offset + 0.015), -0.5], [flip * (0.075 + offset * 0.16), 0.5], [flip * (0.07 + offset * 0.16), 0.5]], 0.099)
        polygon(wallInk, [[-flip * 0.5, -0.5], [-flip * 0.40, -0.5], [-flip * 0.05, 0.5], [-flip * 0.5, 0.5]], 0.098)
      }
      // Each half-metre panel carries a different dashboard/feed layout, rather
      // than repeating the same station illustration across the whole cabinet.
      switch (i) {
        case 0: trackScene(1); break
        case 1: trackScene(-1); bar(rail, -0.25, 0.25, 0.16, 0.12); bar(wallInk, 0.23, -0.26, 0.12, 0.1); break
        case 2: // route map
          polygon(rail, [[-0.45, 0.22], [-0.28, 0.22], [-0.08, -0.18], [0.12, -0.18], [0.3, 0.22], [0.46, 0.22], [0.46, 0.31], [0.24, 0.31], [0.06, -0.08], [-0.14, -0.08], [-0.34, 0.31], [-0.45, 0.31]], 0.098)
          for (const cx of [-0.32, -0.1, 0.1, 0.3]) bar(floor, cx, 0.265, 0.08, 0.2)
          bar(wallInk, 0, -0.32, 0.72, 0.08); break
        case 3: // CCTV frame and subject
          bar(wallInk, 0, 0, 0.88, 0.9)
          bar(track, 0, 0, 0.78, 0.78)
          bar(floor, 0, 0, 0.68, 0.62)
          polygon(passenger, [[-0.12, -0.1], [-0.03, -0.1], [-0.03, 0.17], [-0.12, 0.17]], 0.101)
          bar(passenger, -0.075, 0.22, 0.13, 0.18, 0.102)
          for (const [cx, cz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) bar(rail, cx!, cz!, 0.12, 0.08, 0.103)
          break
        case 4: // passenger count chart
          bar(track, 0, -0.35, 0.78, 0.06)
          for (let n = 0; n < 5; n++) bar([rail, wallInk, passenger, rail, wallInk][n]!, -0.32 + n * 0.16, -0.12 + (n % 3) * 0.08, 0.09, 0.36 + (n % 3) * 0.12)
          break
        case 5: // timetable rows
          bar(wallInk, 0, 0.34, 0.78, 0.16)
          for (let n = 0; n < 4; n++) { bar(n % 2 ? floor : track, 0, 0.12 - n * 0.17, 0.78, 0.09); bar(rail, -0.26, 0.12 - n * 0.17, 0.14 + (n % 2) * 0.08, 0.035) }
          break
        case 6: // train profile
          bar(wallInk, 0, 0, 0.88, 0.72)
          bar(floor, 0, -0.22, 0.78, 0.14)
          bar(rail, 0, 0.05, 0.68, 0.34)
          bar(track, 0, 0.05, 0.56, 0.22)
          for (const cx of [-0.2, 0, 0.2]) bar(floor, cx, 0.08, 0.14, 0.16)
          break
        case 7: // signal status columns
          for (let n = 0; n < 4; n++) { bar(track, -0.3 + n * 0.2, 0, 0.13, 0.68); bar([rail, wallInk, passenger, rail][n]!, -0.3 + n * 0.2, 0.22 - (n % 2) * 0.16, 0.09, 0.13) }
          break
        case 8: // crowd density camera
          bar(floor, 0, 0, 0.88, 0.88)
          for (let n = 0; n < 6; n++) { const cx = -0.34 + (n % 3) * 0.34; const cz = 0.22 - Math.floor(n / 3) * 0.42; bar(passenger, cx, cz, 0.11, 0.3); bar(wallInk, cx, cz + 0.23, 0.13, 0.13) }
          break
        case 9: // warning / incident panel
          bar(track, 0, 0, 0.88, 0.88)
          polygon(rail, [[0, 0.42], [0.4, -0.32], [-0.4, -0.32]], 0.101)
          bar(track, 0, 0.03, 0.055, 0.38, 0.103)
          bar(track, 0, -0.24, 0.08, 0.08, 0.103)
          break
        case 10: // live service waveform
          bar(track, 0, 0, 0.88, 0.88)
          polygon(rail, [[-0.44, 0], [-0.3, 0], [-0.22, 0.34], [-0.12, -0.3], [-0.02, 0.1], [0.08, 0], [0.18, 0.26], [0.27, -0.2], [0.35, 0], [0.44, 0]], 0.101)
          bar(wallInk, 0, -0.36, 0.7, 0.06)
          break
        default: // tiled operations dashboard
          for (let n = 0; n < 4; n++) { const cx = n % 2 ? 0.22 : -0.22; const cz = n < 2 ? 0.22 : -0.22; bar([wallInk, rail, passenger, track][n]!, cx, cz, 0.34, 0.32); bar(floor, cx, cz + 0.03, 0.19 + (n % 2) * 0.06, 0.06) }
      }
      if (wall) {
        // The wall is local -y. Turn the ink toward the room, retaining the wall anchor.
        view.rotation.z = Math.PI
        view.position.y = 2 * y
      }
      g.add(view)
    }
    plate(g, mats.ledGreen, 0.025, 0.015, width / 2 - 0.05, y + (wall ? 0.095 : -0.095), z - height / 2 + 0.04, wall ? Math.PI : 0)
    const views = g.children.filter(child => child.name.startsWith('monitor-view-'))
    planarArtworkDetail(g, views, width, height, y + (wall ? .107 : -.107), z, wall, mat => ownedMaterial(this.ctx, mat))
    placeLocal(g, mod)
    if (!mod.cfg.wallFace) {
      const span = mod.w > 0 ? mod.w : (wall ? 3 : 1)
      const [dx, dy] = rotateLocal(mod.rot, (span - 1) / 2, 0)
      g.position.x += dx
      g.position.y += dy
    }
    return g
  }
}
