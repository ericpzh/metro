// Passenger-information screen (电视) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { isHighDetail, isLowDetail, tierPanelGeometry, tierRodGeometry } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, modelCeilingLocal, ownedMaterial, slab, plate, plateOf, placeLocal } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { posterFor } from '../../../sim/billboards.ts'
import { TV_BEZEL, TV_SCREEN_WIDTH, type TvPairSlot } from '../../../sim/tvs.ts'
import { tvStyleFor } from '../../../sim/cityStyles.ts'
import type { Module } from '../../../sim/types.ts'
import { tvPosterRectFor } from '../../stationDisplay.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

/**
 * The 电视 and 广告牌 window: a lit pane sits inside a dark slab, and a plane that
 * is coplanar with the slab's surface z-fights it — which reads as a black window
 * rather than as a rendering fault. Every lit pane over a slab stands this far
 * proud of it. The 广告牌 uses 0.025 for the same reason.
 */
const LIT_STAND_OFF = 0.015

/**
 * How deep one 电视's panel is, either side of its own origin — the body of a single
 * screen, and half the body of a back-to-back pair. The pair is exactly two of these
 * and no more (`TV_PAIR_MARGIN` is the only slack), so a merged pair reads as two
 * screens back to back in a slim housing rather than as a metre-deep box: two thin
 * televisions, back to back.
 */
const TV_HALF_DEPTH = 0.05

/**
 * The seam between the two members of a pair, metres: their backing slabs stop this
 * far short of the cell's mid-plane so the two bodies touch but do not coincide. It
 * is also what a lone 电视 has always had between its backing and the screen centre,
 * so the same arithmetic gives both bodies.
 */
const TV_PAIR_MARGIN = 0.01

/**
 * The screen's centre, in metres, below the surface a hung 电视 hangs from: the drop its own rods
 * make, so the screen sits close under the slab rather than a metre down.
 */
const TV_HANG = 0.85

/**
 * Passenger-information screen (电视, 装饰): a slim dark bezel with a bright
 * screen, hung by two rods from the storey ceiling like the 指示牌. The floor top
 * is the local origin and the ceiling is the real slab over the cell
 * (`hangCeilingLocal`), which is exactly what `ceilingMountMissing` required before it
 * could be placed.
 *
 * The screen is **two** lit panes, not one poster. Down the left is the station
 * board — line shield, 本趟 / 下趟 / 第三趟列车开往, the countdown and the clock —
 * drawn by `render/stationDisplay.ts` as one unlit texture, because it is authored
 * information rather than artwork. To its right is the **content window**: the
 * only part that carries artwork, and the only part the scene re-points on its own
 * cadence (`SceneRenderer.updateAdScreens`). A real platform TV is exactly this
 * shape — information beside the feed — so a poster never has to pretend to be a
 * departure board.
 *
 * **The board faces one way only.** The piece hangs against a wall or the platform
 * edge, so there is one viewing side: the local **−y** face. What the other side
 * shows is its own dark backing — a blank panel, which is what the back of a
 * television looks like. Both lit panes therefore ride the −y face of their backing
 * slab; putting one on the slab's centre line buries it, and the window then reads
 * as a black rectangle.
 *
 * **Two of them back to back are one piece of hardware.** A second 电视 on the same
 * cell turned to face the other way (`sim/tvs.ts`) is drawn as a *pair*: one housing,
 * one bezel, one pair of suspension rods, with a lit face each side — the concourse
 * screen a passage walked both ways hangs overhead. The housing is **two panels
 * thick** (`TV_HALF_DEPTH` either side of the cell's centre), because that is all the
 * object is: two thin televisions stood against each other. It deliberately does not
 * fill the cell — a metre-deep box reads as a chunk of concrete hung from the
 * ceiling, which is not what the piece is.
 *
 * Drawing the two solo models instead is not merely twice the geometry: the housing
 * is symmetric about its centre, so the two backings are left-half-coincident and the
 * station board lands exactly coplanar with the far face of the opposite backing. The
 * board then z-fights its neighbour and loses its outer 0.006 m to it
 * (`test/tv-pair.test.mjs` measures both). The pair branch below is what removes that:
 * each member's backing stops `TV_PAIR_MARGIN` short of the seam, and each lit face
 * sits proud of the surface the two screens share.
 */
function buildTv(ctx: ModuleContext, mod: Extract<Module, { type: 'tv' }>): THREE.Group {
  const g = new THREE.Group()
  const mats = ctx.mats
  // The screen is wider than one cell is deep, which is fine for hung hardware —
  // `ceilingMountMissing` only asks for a ceiling, and the piece is decor.
  const sw = TV_SCREEN_WIDTH
  const sh = 0.8
  // The screen rides **just under** the surface it hangs from (`hangCeilingLocal`): the slab over
  // its cell, or the line the player aimed at — its own 0.85 m of rod, so it hugs the ceiling the
  // way it always did and follows a taller one instead of keeping a height of its own.
  const ceiling = modelCeilingLocal(ctx, mod)
  const zc = ceiling - TV_HANG
  // A lone 电视 is one slim panel (0.1 m through). A pair is **two** of them back to
  // back, not a box as deep as the cell: the two screens sit against each other and
  // the housing is only as thick as the pair of them.
  const slot: TvPairSlot = ctx.tvPairSlot?.(mod.id) ?? { hangs: true, depth: 0, rodId: mod.id }
  const paired = slot.depth > 0
  const bodyHalf = TV_HALF_DEPTH * (paired ? 2 : 1)
  const depth = bodyHalf * 2
  // Every lit pane prints on the local −y face, paired or not — that is the model the
  // station has always had. **Which side of the cell that lands on is `placeLocal`'s
  // job, not this one's**: the two members of a pair differ by a half-turn of `rot`,
  // so the same local face and the same local offsets come out on opposite sides of
  // the cell. Turning the panes here as well would cancel that half-turn and drop
  // both screens on one side — see the `depth` note in `sim/tvs.ts`.
  const surface = -bodyHalf
  // One pane's own dark backing, spanning from the body's mid-plane out to the body's
  // face less `TV_PAIR_MARGIN`. On a lone 电视 that is the 0.04 m slab it has always
  // had; on a pair the two of them meet 0.02 m apart down the middle of the cell,
  // where the shared housing hides the seam, instead of occupying each other's space.
  const backingDepth = bodyHalf - TV_PAIR_MARGIN
  const backingCentre = bodyHalf - backingDepth / 2
  const tvStyle = tvStyleFor(ctx.data.cityStyle)
  const rodMat = tvStyle === 'guangzhou' || tvStyle === 'nanjing' ? mats.steel : mats.darkSteel
  const posterRect = tvPosterRectFor(ctx.data.cityStyle)
  // Only the element that hangs the pair carries the suspension: one rod pair and
  // one set of ceiling plates for the object, not two overlapping sets.
  const low = isLowDetail(), high = isHighDetail()
  const ownsHousing = !paired || slot.hangs
  const hw = ownsHousing && !low ? new DisplayFrameHardware() : null
  const bw = TV_BEZEL
  const housingTop = zc + sh / 2 + bw
  const housingBot = zc - sh / 2 - bw
  const outerHalfX = sw / 2 + bw
  if (ownsHousing) {
    const rodXs = [-0.42, 0.42]
    for (let i = 0; i < rodXs.length; i++) {
      const x = rodXs[i]!
      const rod = new THREE.Mesh(tierRodGeometry(0.05, 0.05, ceiling - (zc + sh / 2) - 0.04, 'z'), rodMat)
      rod.position.set(x, 0, (zc + sh / 2 + ceiling) / 2)
      rod.name = `tv-rod-${i}`
      g.add(rod)
      if (!low) {
        const plateH = 0.04 - CEILING_MOUNT_CLEARANCE
        slab(g, mats.darkSteel, x, 0, ceiling - CEILING_MOUNT_CLEARANCE - plateH / 2, 0.16, 0.16, plateH)
        hw!.ceilingMountHardware(x, 0, ceiling, 0.16, 0.16, 0.04, 0.05, housingTop, 'rod')
      }
    }
  }
  // An open bezel frame around the screen, so the panel reads as a piece of
  // hardware rather than a floating image. Drawn once for the pair: a second frame
  // in the same cell would be coplanar with this one on all six faces.
  if (ownsHousing) {
    if (low) {
      const lowBezel = new THREE.Mesh(tierPanelGeometry(sw + 2 * bw, depth, sh + 2 * bw, 'y', 'low'), mats.darkSteel)
      lowBezel.position.set(0, 0, zc)
      g.add(lowBezel)
    } else {
      slab(g, mats.darkSteel, 0, 0, zc + sh / 2 + bw / 2, sw + 2 * bw, depth, bw)
      slab(g, mats.darkSteel, 0, 0, zc - sh / 2 - bw / 2, sw + 2 * bw, depth, bw)
      for (const x of [-(sw + bw) / 2, (sw + bw) / 2]) slab(g, mats.darkSteel, x, 0, zc, bw, depth, sh)
    }

    if (hw) {
      // Front stepped bezel frame (and mirrored rear bezel when paired back-to-back).
      // Strictly stays within |y| <= bodyHalf + 0.012 (< bodyHalf + LIT_STAND_OFF = 0.015)
      // and notches cleanly around each side's lower-bezel status LED window.
      const bezelFaces: readonly ('-y' | '+y')[] = paired ? ['-y', '+y'] : ['-y']
      for (const face of bezelFaces) {
        const sign = face === '-y' ? -1 : 1
        const faceY = sign * bodyHalf
        // Paired mate is rotated 180 deg around Z, mirroring its LED to -x on the +y face.
        const ledSign = face === '-y' ? 1 : -1
        const notch: readonly [number, number] = ledSign > 0 ? [0.555, 0.685] : [-0.685, -0.555]
        hw.frameBezelWithMiters(face, 0, faceY, zc, sw, sh, bw, bw, 0.0082, {
          railBucket: 'darkSteel',
          gasketWidth: 0.010,
          gasketProud: 0.0042,
          outerInset: 0.003,
          bottomNotchX: notch,
          screwRadius: 0.0052,
        })
        // Mid-span bezel fasteners on top & bottom rails and vertical midpoints.
        const screwY = faceY + sign * 0.0082
        hw.screw(face, 0, screwY, zc + sh / 2 + bw * 0.54, 0.0050, 0.0022)
        hw.screw(face, 0, screwY, zc - sh / 2 - bw * 0.54, 0.0050, 0.0022)
        for (const sx of [-1, 1]) {
          hw.screw(face, sx * (sw / 2 + bw * 0.54), screwY, zc, 0.0050, 0.0022)
        }
        // Subtle brushed stainless accent reveal strips along the outer 3 mm perimeter step.
        hw.faceBox('steel', face, 0, faceY, zc + sh / 2 + bw - 0.0015, 0, 0, 0.0025, sw + bw * 2 - 0.012, 0.0028, 0.005)
        hw.faceBox('steel', face, 0, faceY, zc - sh / 2 - bw + 0.0015, 0, 0, 0.0025, sw + bw * 2 - 0.012, 0.0028, 0.005)
        // Recessed dark sensor/LED indicator pocket + 4 micro OSD buttons beside ledGreen.
        const ledCenterX = ledSign * (sw / 2 - 0.09)
        hw.faceBox('black', face, ledCenterX, faceY, zc - sh / 2 - 0.032, 0, 0, 0.0016, 0.120, 0.056, 0.0032)
        if (high) {
          // IR receiver window next to the status LED inside the pocket.
          hw.faceBox('darkSteel', face, ledCenterX - ledSign * 0.042, faceY, zc - sh / 2 - 0.035, 0, 0, 0.0026, 0.020, 0.012, 0.0020)
          // 4 crisp OSD service buttons seated on the raised bottom bezel beside the pocket.
          for (let b = 0; b < 4; b++) {
            const bx = ledSign * (0.49 - b * 0.028)
            hw.faceBox('black', face, bx, faceY, zc - sh / 2 - 0.036, 0, 0, 0.0086, 0.015, 0.011, 0.0014)
            hw.faceBox('steel', face, bx, faceY, zc - sh / 2 - 0.036, 0, 0, 0.0098, 0.011, 0.007, 0.0014)
          }
        }
      }

      // Continuous center clamshell parting seam around top, bottom, left, and right flanks.
      hw.seam('+z', 0, 0, housingTop, sw + bw * 2 - 0.012, 0.0045)
      hw.seam('-z', 0, 0, housingBot, sw + bw * 2 - 0.012, 0.0045)
      hw.seam('-x', -outerHalfX, 0, zc, 0.0045, sh + bw * 2 - 0.012)
      hw.seam('+x', outerHalfX, 0, zc, 0.0045, sh + bw * 2 - 0.012)

      // Top exhaust cooling louver banks + power/data conduit entry gland beside the right rod.
      if (paired) {
        for (const sy of [-0.048, 0.048]) {
          hw.louverBank('+z', 0, sy, housingTop, 0.44, 0.068, high ? 5 : 2, { orient: 'horizontal', proud: 0.0045 })
          for (const sx of [-0.60, 0.60]) {
            hw.louverBank('+z', sx, sy, housingTop, 0.22, 0.068, high ? 4 : 2, { orient: 'horizontal', proud: 0.0045 })
          }
        }
      } else {
        hw.louverBank('+z', 0, 0.010, housingTop, 0.48, 0.058, high ? 4 : 2, { orient: 'horizontal', proud: 0.0045 })
        for (const sx of [-0.60, 0.60]) {
          hw.louverBank('+z', sx, 0.010, housingTop, 0.22, 0.058, high ? 4 : 2, { orient: 'horizontal', proud: 0.0045 })
        }
      }
      if (high) hw.cableGland('+z', 0.29, 0.015, housingTop, 0.011, 0.014)

      // Bottom intake cooling louvers + underside release cam latches.
      const botBankD = paired ? 0.068 : 0.058
      const botBankYs = paired ? [-0.048, 0.048] : [0.008]
      for (const by of botBankYs) {
        for (const bx of [-0.48, 0, 0.48]) {
          hw.louverBank('-z', bx, by, housingBot, 0.30, botBankD, high ? 4 : 2, { orient: 'horizontal', proud: 0.0045 })
        }
      }
      for (const lx of [-0.24, 0.24]) {
        hw.camLock('-z', lx, 0, housingBot, 0.0085, 0.0032)
      }

      // Left & right flank hardware (louvers, diagnostic hatch, splice brackets on paired units).
      if (paired) {
        // Right flank: hinged diagnostic service hatch + upper/lower louver banks.
        hw.accessHatch('+x', outerHalfX, 0, zc, 0.135, 0.34, {
          hingeSide: 'left',
          hinges: 2,
          locks: 1,
          proud: 0.0045,
          pullHandle: true,
        })
        for (const sz of [-0.30, 0.30]) {
          hw.louverBank('+x', outerHalfX, 0, zc + sz, 0.13, 0.18, high ? 6 : 2, { orient: 'horizontal', proud: 0.0045 })
        }
        // Left flank: symmetrical cooling louvers + cable/ground boss.
        for (const sz of [-0.26, 0.02, 0.28]) {
          hw.louverBank('-x', -outerHalfX, 0, zc + sz, 0.13, 0.20, high ? 6 : 2, { orient: 'horizontal', proud: 0.0045 })
        }
        // Bolted stainless joiner straps bridging the back-to-back seam at the 4 corners.
        for (const face of ['-x', '+x'] as const) {
          const fx = face === '-x' ? -outerHalfX : outerHalfX
          for (const sz of [-0.41, 0.41]) {
            hw.faceBox('steel', face, fx, 0, zc + sz, 0, 0, 0.0022, 0.092, 0.036, 0.0044)
            for (const sy of [-0.030, 0.030]) {
              hw.screw(face, fx + (face === '+x' ? 0.0044 : -0.0044), sy, zc + sz, 0.0042, 0.0020)
            }
          }
        }
      } else {
        // Solo TV flanks: slim side louvers + right-side recessed USB/RJ45 service cover.
        for (const face of ['-x', '+x'] as const) {
          const fx = face === '-x' ? -outerHalfX : outerHalfX
          hw.louverBank(face, fx, 0.006, zc + 0.18, 0.056, 0.28, high ? 8 : 3, { orient: 'horizontal', proud: 0.0042 })
          for (const sz of [-0.41, 0.41]) {
            hw.screw(face, fx, 0, zc + sz, 0.0045, 0.0024)
          }
        }
        hw.accessHatch('+x', outerHalfX, 0.006, zc - 0.18, 0.058, 0.22, {
          hingeSide: 'top',
          hinges: 1,
          locks: 1,
          proud: 0.0042,
        })
        hw.louverBank('-x', -outerHalfX, 0.006, zc - 0.18, 0.056, 0.24, high ? 7 : 3, { orient: 'horizontal', proud: 0.0042 })

        // Solo TV rear enclosure (+y = +bodyHalf): recessed clamshell seams, central hinged
        // maintenance hatch, 4 cooling louver grilles, VESA bosses, rating plate, and conduit bay.
        const backY = bodyHalf
        hw.seam('+y', 0, backY, zc + sh / 2, sw, 0.0045)
        hw.seam('+y', 0, backY, zc - sh / 2, sw, 0.0045)
        hw.seam('+y', -sw / 2, backY, zc, 0.0045, sh)
        hw.seam('+y', sw / 2, backY, zc, 0.0045, sh)

        // Central hinged service access hatch for controller board & PSU.
        hw.accessHatch('+y', 0, backY, zc - 0.01, 0.52, 0.44, {
          hingeSide: 'left',
          hinges: 2,
          locks: 2,
          proud: 0.0052,
          pullHandle: true,
          stiffener: true,
        })
        // Four VESA / service-rail anchor bosses flanking the hatch.
        if (high) {
          for (const vx of [-0.31, 0.31]) {
            for (const vz of [-0.25, 0.25]) {
              hw.faceBox('darkSteel', '+y', vx, backY, zc + vz, 0, 0, 0.0026, 0.038, 0.038, 0.0052)
              hw.screw('+y', vx, backY + 0.0052, zc + vz, 0.0060, 0.0026)
            }
          }
        }
        // Four rear cooling louver grilles (upper exhaust + lower intake on left & right wings).
        for (const lx of [-0.51, 0.51]) {
          hw.louverBank('+y', lx, backY, zc + 0.23, 0.31, 0.16, high ? 6 : 2, { orient: 'horizontal', proud: 0.0050 })
          hw.louverBank('+y', lx, backY, zc - 0.25, 0.31, 0.12, high ? 5 : 2, { orient: 'horizontal', proud: 0.0050 })
        }
        if (high) {
          // Right rear stainless serial/rating nameplate.
          hw.nameplate('+y', 0.51, backY, zc - 0.02, 0.16, 0.09, 0.0030)
          // Left rear recessed power/data conduit pocket with dual cable glands & earthing stud.
          hw.faceBox('black', '+y', -0.51, backY, zc - 0.02, 0, 0, 0.0018, 0.18, 0.11, 0.0036)
          hw.faceBox('darkSteel', '+y', -0.51, backY, zc - 0.02, 0, 0, 0.0028, 0.164, 0.094, 0.0022)
          hw.cableGland('+y', -0.55, backY + 0.0038, zc - 0.02, 0.010, 0.007)
          hw.cableGland('+y', -0.47, backY + 0.0038, zc - 0.02, 0.010, 0.007)
          hw.screw('+y', -0.42, backY, zc - 0.09, 0.0048, 0.0026)
        }
        // Rear perimeter cover bolts.
        for (const bx of [-0.74, 0, 0.74]) {
          for (const bz of [-0.43, 0.43]) {
            hw.screw('+y', bx, backY, zc + bz, 0.0052, 0.0028)
          }
        }
      }

      hw.flush(
        g,
        { darkSteel: mats.darkSteel, steel: mats.steel, black: mats.black, rod: rodMat },
        { prefix: 'tv-frame', rodMeshName: 'tv-rod-hardware' },
      )
    }
  }

  // The video overlays the full station plate; shared fractions keep the footer / sidebar clear.
  const winW = sw * posterRect.w
  const winX = -sw / 2 + sw * (posterRect.x + posterRect.w / 2)
  // The station plate covers the screen behind the video, leaving its footer visible.
  if (!low) slab(g, mats.black, 0, -backingCentre, zc, sw, backingDepth, sh)
  const plateTex = ctx.tvPlate(mod.id, mod.x + 0.5, mod.y + 0.5)
  plateTex.wrapS = THREE.ClampToEdgeWrapping
  plateTex.repeat.set(1, 1)
  plateTex.offset.set(0, 0)
  const plateMesh = plate(g, ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map: plateTex })), sw, sh, 0, surface - LIT_STAND_OFF, zc, 0)
  plateMesh.renderOrder = 1
  plateMesh.userData.adStationPlate = mod.id

  // Content window: the artwork, cropped to fill the window. The scene may
  // re-point this at another poster later, so the mesh is registered by role and
  // the module's frozen slug is only the opening frame.
  const winH = sh * posterRect.h
  const winZ = zc + sh / 2 - sh * (posterRect.y + posterRect.h / 2)
  const poster = posterFor(mod.cfg.poster)
  const face = ctx.ads.adFace(poster.slug, winW, winH)
  // **Proud of its own backing, and clear of it.** Both the board and the window
  // are slabs; a lit pane on the slab's centre line is buried in it, and one on the
  // slab's surface merely z-fights it — either way the window renders as a flat
  // black rectangle with no error anywhere. The pane goes half a slab out plus a
  // stand-off, the same relationship the 广告牌 uses for its poster.
  const screen = plateOf(g, face.geometry, face.material, winX, surface - LIT_STAND_OFF - 0.001, winZ, 0)
  screen.renderOrder = 2
  screen.userData.adPoster = poster.slug
  screen.userData.adWindow = { x: winX, z: winZ, w: winW, h: winH }
  // Power / status light on the lower bezel, on this element's own side.
  plate(g, mats.ledGreen, 0.05, 0.05, sw / 2 - 0.09, surface - 0.005, zc - sh / 2, 0)
  g.userData.adScreen = screen
  return g
}

export class TvModel extends PieceBuilder {
  readonly kind = 'tv'
  build(mod: Extract<Module, { type: 'tv' }>): THREE.Group {
    return placeLocal(buildTv(this.ctx, mod), mod)
  }
}

