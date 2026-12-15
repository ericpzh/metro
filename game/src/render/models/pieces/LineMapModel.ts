// Line system map (线网图) builder. One piece file per piece; see PieceBuilder.ts
// for the shared kit.

import * as THREE from 'three'
import { isHighDetail, isLowDetail, tierPanelGeometry, tierRodGeometry } from '../tierGeometry.ts'
import { PieceBuilder, applyWallFace, plate, plateOf, slab } from '../PieceBuilder.ts'
import type { ModuleContext, PrintedFace } from '../PieceBuilder.ts'
import { lineMapSpec } from '../../../sim/linemaps.ts'
import { normRot, rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'
import type { DisplayHardwareMats } from './DisplayFrameHardware.ts'

/**
 * How far the whole board stands off the wall's face, metres (`−y` is the wall).
 * The board is a framed panel like a 广告牌's housing, so it sits a hand's width
 * proud — its back face flush with the wall — and its lit face another few
 * centimetres out again.
 */
const BOARD_OFFSET = 0.42

/** The board's frame, metres: the backing's depth and the plate's stand-off. */
const FRAME_DEPTH = 0.16
const FACE_STAND_OFF = 0.025

/** Stand lightbox chassis and dual-face bezel depths, metres. */
const STAND_CHASSIS_DEPTH = 0.12
const STAND_BEZEL_DEPTH = 0.02
const STAND_FACE_Y = STAND_CHASSIS_DEPTH / 2 + STAND_BEZEL_DEPTH // 0.080 m

/**
 * Shared industrial backlit lightbox framing hardware matching `BillboardModel.ts`:
 * stepped stainless snap-door bezel strictly outside the `pw × ph` print aperture,
 * recessed dark EPDM gasket, corner miter grooves & countersunk security screws,
 * scale-adaptive perimeter fasteners, door-to-chassis parting shadow seams, barrel
 * hinges & quarter-turn cam locks, top/bottom/side cooling louver vent banks,
 * underside weep slots, right-flank LED-driver access hatch + conduit gland +
 * stainless rating nameplate, and either rear wall-mount cleats (`wall`) or an
 * underside bolted post receiver saddle (`stand`).
 *
 * Geometry is grouped into four edge-anchored `THREE.Group`s (`linemap-edge-{top,
 * bottom,left,right}`) positioned at the exact print-aperture edges so Unity's
 * `StationLineMapArtwork.AdaptGeometry` can slide and 1-axis-scale each edge to
 * any non-square city map aspect ratio with zero gasket gap and zero bezel
 * distortion, while Three.js `batchStaticModule` merges siblings per material.
 * Frame hardware is skipped entirely in Web Low LOD so Low stays within
 * strict triangle budgets (`4` wall / `18` stand).
 */
function addLineMapFrameHardware(
  parent: THREE.Group,
  mats: DisplayHardwareMats,
  opts: {
    mount: 'wall' | 'stand'
    pw: number
    ph: number
    pz: number
    bodyPadW: number
    bodyPadH: number
    borderW: number
    borderH: number
    gasketWidth: number
    screwRadius: number
    chassisCenterY: number
    chassisHalfD: number
    faces: readonly { dir: '-y' | '+y'; faceY: number; seamY: number; hingeY: number }[]
  },
): void {
  const {
    mount, pw, ph, pz, bodyPadW, bodyPadH, borderW, borderH,
    gasketWidth: gw, screwRadius, chassisCenterY, chassisHalfD, faces,
  } = opts
  const high = isHighDetail()
  const bezelProud = 0.0085
  const gasketProud = 0.0046
  const outerInset = 0.003
  const railW = borderW - gw - outerInset
  const railH = borderH - gw - outerInset
  const outerHalfW = pw / 2 + borderW - outerInset
  const outerW = outerHalfW * 2
  const bodyFullW = pw + bodyPadW * 2
  const bodyFullH = ph + bodyPadH * 2
  const sideSpanH = ph + gw * 2
  const portrait = pw < ph * 0.85
  const isStand = mount === 'stand'

  const topHw = new DisplayFrameHardware()
  const botHw = new DisplayFrameHardware()
  const leftHw = new DisplayFrameHardware()
  const rightHw = new DisplayFrameHardware()

  const cornerScrewX = outerHalfW - Math.max(railW * 0.52, screwRadius * 2.2)
  const hScrewSpans = Math.max(2, Math.round(pw / 1.15))
  const vScrewSpans = Math.max(2, Math.round(ph / 1.05))
  const topRailZ = gw + railH / 2
  const botRailZ = -(gw + railH / 2)
  const leftRailX = -(gw + railW / 2)
  const rightRailX = gw + railW / 2
  const seamN = bezelProud + 0.0007
  const seamThick = 0.0024

  // 1. Stepped snap-door bezel rails, inner EPDM gasket, outer reveal shadow lip,
  //    corner miters, corner & perimeter security screws, and door-to-chassis parting seams.
  for (const f of faces) {
    const screwFaceY = f.dir === '-y' ? f.faceY - bezelProud : f.faceY + bezelProud

    // Top edge gasket, rail, outer reveal lip, corner miters, corner & intermediate screws.
    topHw.faceBox('black', f.dir, 0, f.faceY, gw / 2, 0, 0, gasketProud * 0.5, pw + gw * 2, gw, gasketProud)
    topHw.faceBox('steel', f.dir, 0, f.faceY, topRailZ, 0, 0, bezelProud * 0.5, outerW, railH, bezelProud)
    topHw.faceBox('darkSteel', f.dir, 0, f.faceY, borderH - 0.0015, 0, 0, 0.0022, (pw / 2 + borderW) * 2 - 0.004, 0.003, 0.0044)
    for (const sx of [-1, 1]) {
      topHw.faceBox('black', f.dir, sx * (outerHalfW - railW), f.faceY, topRailZ, 0, 0, seamN, seamThick, railH - 0.002, 0.0014)
      topHw.screw(f.dir, sx * cornerScrewX, screwFaceY, topRailZ, screwRadius, 0.0024, 'steel')
    }
    for (let i = 1; i < hScrewSpans; i++) {
      const sx = -pw / 2 + (i * pw) / hScrewSpans
      topHw.screw(f.dir, sx, screwFaceY, topRailZ, 0.0052, 0.0022)
    }

    // Bottom edge gasket, rail, outer reveal lip, corner miters, corner & intermediate screws.
    botHw.faceBox('black', f.dir, 0, f.faceY, -gw / 2, 0, 0, gasketProud * 0.5, pw + gw * 2, gw, gasketProud)
    botHw.faceBox('steel', f.dir, 0, f.faceY, botRailZ, 0, 0, bezelProud * 0.5, outerW, railH, bezelProud)
    botHw.faceBox('darkSteel', f.dir, 0, f.faceY, -(borderH - 0.0015), 0, 0, 0.0022, (pw / 2 + borderW) * 2 - 0.004, 0.003, 0.0044)
    for (const sx of [-1, 1]) {
      botHw.faceBox('black', f.dir, sx * (outerHalfW - railW), f.faceY, botRailZ, 0, 0, seamN, seamThick, railH - 0.002, 0.0014)
      botHw.screw(f.dir, sx * cornerScrewX, screwFaceY, botRailZ, screwRadius, 0.0024, 'steel')
    }
    for (let i = 1; i < hScrewSpans; i++) {
      const sx = -pw / 2 + (i * pw) / hScrewSpans
      botHw.screw(f.dir, sx, screwFaceY, botRailZ, 0.0052, 0.0022)
    }

    // Left & right edge gaskets, rails, and intermediate vertical fasteners.
    leftHw.faceBox('black', f.dir, -gw / 2, f.faceY, 0, 0, 0, gasketProud * 0.5, gw, ph, gasketProud)
    leftHw.faceBox('steel', f.dir, leftRailX, f.faceY, 0, 0, 0, bezelProud * 0.5, railW, sideSpanH, bezelProud)
    rightHw.faceBox('black', f.dir, gw / 2, f.faceY, 0, 0, 0, gasketProud * 0.5, gw, ph, gasketProud)
    rightHw.faceBox('steel', f.dir, rightRailX, f.faceY, 0, 0, 0, bezelProud * 0.5, railW, sideSpanH, bezelProud)
    for (let i = 1; i < vScrewSpans; i++) {
      const sz = -ph / 2 + (i * ph) / vScrewSpans
      leftHw.screw(f.dir, leftRailX, screwFaceY, sz, 0.0050, 0.0022)
      rightHw.screw(f.dir, rightRailX, screwFaceY, sz, 0.0050, 0.0022)
    }

    // 2. Door-to-chassis parting shadow gap around all 4 edges right behind each steel bezel.
    topHw.seam('+z', 0, f.seamY, bodyPadH, bodyFullW - 0.012, 0.0045)
    botHw.seam('-z', 0, f.seamY, -bodyPadH, bodyFullW - 0.012, 0.0045)
    leftHw.seam('-x', -bodyPadW, f.seamY, 0, 0.0045, bodyFullH - 0.012)
    rightHw.seam('+x', bodyPadW, f.seamY, 0, 0.0045, bodyFullH - 0.012)

    // 3. Door barrel hinges & quarter-turn cam locks (strictly inside outer border envelope).
    if (portrait) {
      const hingeCount = Math.max(2, Math.min(4, Math.round(ph / 0.55)))
      for (let i = 0; i < hingeCount; i++) {
        const frac = hingeCount === 1 ? 0 : (i / (hingeCount - 1) - 0.5) * 0.68
        const hz = frac * ph
        leftHw.cyl('darkSteel', -(bodyPadW + 0.008), f.hingeY, hz, 0.0075, 0.044, 'z', 8)
        leftHw.cyl('steel', -(bodyPadW + 0.008), f.hingeY, hz, 0.0048, 0.062, 'z', 8)
      }
      for (const frac of [-0.26, 0.26]) {
        rightHw.camLock(f.dir, rightRailX, screwFaceY, frac * ph, 0.0082, 0.0026)
      }
    } else {
      const hingeCount = Math.max(2, Math.min(6, Math.round(pw / 1.15) + 1))
      for (let i = 0; i < hingeCount; i++) {
        const frac = hingeCount === 1 ? 0 : (i / (hingeCount - 1) - 0.5) * 0.78
        const hx = frac * pw
        topHw.cyl('darkSteel', hx, f.hingeY, bodyPadH + 0.008, 0.0075, 0.056, 'x', 8)
        topHw.cyl('steel', hx, f.hingeY, bodyPadH + 0.008, 0.0048, 0.076, 'x', 8)
      }
      const lockCount = Math.max(2, Math.min(5, Math.round(pw / 1.35) + 1))
      for (let i = 0; i < lockCount; i++) {
        const frac = lockCount === 1 ? 0 : (i / (lockCount - 1) - 0.5) * 0.70
        const lx = frac * pw
        botHw.camLock(f.dir, lx, screwFaceY, botRailZ, 0.0085, 0.0026)
        // Underside cam lock: skip the central post zone on stand totems.
        if (!isStand || Math.abs(lx) > 0.14) {
          const underY = isStand ? f.hingeY * 0.78 : -0.382
          botHw.camLock('-z', lx, underY, -bodyPadH, 0.0080, 0.0032)
        }
      }
    }
  }

  // 4. Top & bottom cooling louver vent banks + underside weep holes.
  const louverY = isStand ? chassisCenterY : -0.432
  const louverDepth = isStand ? Math.min(0.072, chassisHalfD * 1.2) : 0.076
  const topVentBanks = pw >= 1.25 ? 2 : 1
  const topBankW = Math.min(0.68, (pw * 0.72) / topVentBanks)
  const ventSlots = high ? 5 : 2
  for (let i = 0; i < topVentBanks; i++) {
    const bx = topVentBanks === 1 ? 0 : (-0.5 + (i + 0.5) / topVentBanks) * (pw * 0.82)
    topHw.louverBank('+z', bx, louverY, bodyPadH, topBankW, louverDepth, ventSlots, { orient: 'horizontal', proud: 0.0055 })
  }
  if (isStand) {
    // Two underside intake banks flanking the central post receiver saddle.
    const botBankW = Math.min(0.56, pw * 0.32)
    for (const sx of [-1, 1]) {
      const bx = sx * (pw * 0.28)
      botHw.louverBank('-z', bx, louverY, -bodyPadH, botBankW, louverDepth, ventSlots, { orient: 'horizontal', proud: 0.0055 })
      if (high) {
        botHw.faceBox('black', '-z', bx, -0.044, -bodyPadH, 0, 0, 0.0014, 0.022, 0.008, 0.0028)
        botHw.faceBox('black', '-z', bx, 0.044, -bodyPadH, 0, 0, 0.0014, 0.022, 0.008, 0.0028)
      }
    }
    // Bolted upper post receiver saddle collar on the underside of the stand chassis.
    botHw.box('darkSteel', 0, 0, -(bodyPadH + 0.007), 0.20, 0.112, 0.014)
    if (high) {
      for (const sx of [-0.076, 0.076]) {
        for (const sy of [-0.038, 0.038]) {
          botHw.cyl('steel', sx, sy, -(bodyPadH + 0.016), 0.0055, 0.006, 'z', 6)
        }
      }
    }
  } else {
    for (let i = 0; i < topVentBanks; i++) {
      const bx = topVentBanks === 1 ? 0 : (-0.5 + (i + 0.5) / topVentBanks) * (pw * 0.82)
      botHw.louverBank('-z', bx, louverY, -bodyPadH, topBankW, louverDepth, ventSlots, { orient: 'horizontal', proud: 0.0055 })
      if (high) botHw.faceBox('black', '-z', bx, -0.384, -bodyPadH, 0, 0, 0.0014, 0.022, 0.008, 0.0028)
    }
  }

  // 5. Right-flank LED-driver / ballast access hatch + conduit gland + nameplate,
  //    and left-flank cooling louvers.
  const flankY = isStand ? chassisCenterY : -0.426
  const flankW = isStand ? 0.084 : 0.088
  const hatchH = Math.max(0.24, Math.min(0.46, ph * 0.44))
  const hatchZ = -Math.min(ph * 0.14, 0.24)
  rightHw.accessHatch('+x', bodyPadW, flankY, hatchZ, flankW, hatchH, {
    hingeSide: 'left',
    hinges: 2,
    locks: 1,
    proud: 0.0052,
    pullHandle: hatchH >= 0.32,
  })
  if (high) {
    rightHw.cableGland('+x', bodyPadW, flankY - 0.010, hatchZ - hatchH / 2 - 0.042, 0.011, 0.013)
    rightHw.screw('+x', bodyPadW, flankY + 0.026, hatchZ - hatchH / 2 - 0.042, 0.0046, 0.0026)
  }
  if (ph >= 0.85) {
    rightHw.louverBank('+x', bodyPadW, flankY, ph * 0.26, flankW, Math.min(0.36, ph * 0.28), high ? 7 : 3, { orient: 'horizontal', proud: 0.0050 })
    if (high) rightHw.nameplate('+x', bodyPadW, flankY, hatchZ + hatchH / 2 + 0.055, Math.min(0.068, flankW - 0.016), 0.046, 0.0026)
  }
  const sideBanks = ph >= 2.2 ? 3 : ph >= 1.0 ? 2 : 1
  const sideBankH = Math.min(0.42, (ph * 0.64) / sideBanks)
  for (let i = 0; i < sideBanks; i++) {
    const bz = sideBanks === 1 ? 0 : (-0.5 + (i + 0.5) / sideBanks) * (ph * 0.68)
    const slots = Math.max(high ? 5 : 2, Math.round(sideBankH * (high ? 22 : 10)))
    leftHw.louverBank('-x', -bodyPadW, flankY, bz, flankW, sideBankH, slots, { orient: 'horizontal', proud: 0.0050 })
  }

  // 6. Bolted rear wall-mount standoff brackets along the y = -0.50 wall plane (`wall` only).
  if (!isStand) {
    const cleatCount = Math.max(2, Math.min(5, Math.round(pw / 1.5) + 1))
    for (let i = 0; i < cleatCount; i++) {
      const cx = cleatCount === 1 ? 0 : (-0.5 + (i + 0.5) / cleatCount) * (pw * 0.86)
      topHw.box('steel', cx, -0.489, bodyPadH + 0.008, 0.082, 0.022, 0.016)
      if (high) topHw.cyl('steel', cx, -0.474, bodyPadH + 0.010, 0.0065, 0.008, 'y', 6)
      botHw.box('steel', cx, -0.489, -(bodyPadH + 0.008), 0.082, 0.022, 0.016)
      if (high) botHw.cyl('steel', cx, -0.474, -(bodyPadH + 0.010), 0.0065, 0.008, 'y', 6)
    }
    const sideCleatZ = Math.max(0.08, ph / 2 + bodyPadH - 0.065)
    for (const sz of [-sideCleatZ, sideCleatZ]) {
      leftHw.box('steel', -(bodyPadW + 0.008), -0.489, sz, 0.016, 0.022, 0.064)
      if (high) leftHw.cyl('steel', -(bodyPadW + 0.008), -0.474, sz, 0.0058, 0.008, 'y', 6)
      rightHw.box('steel', bodyPadW + 0.008, -0.489, sz, 0.016, 0.022, 0.064)
      if (high) rightHw.cyl('steel', bodyPadW + 0.008, -0.474, sz, 0.0058, 0.008, 'y', 6)
    }
  }

  const mountEdge = (name: string, prefix: string, hw: DisplayFrameHardware, x: number, y: number, z: number): void => {
    const edge = new THREE.Group()
    edge.name = name
    edge.position.set(x, y, z)
    hw.flush(edge, mats, { prefix })
    parent.add(edge)
  }
  mountEdge('linemap-edge-top', 'linemap-top', topHw, 0, 0, pz + ph / 2)
  mountEdge('linemap-edge-bottom', 'linemap-bottom', botHw, 0, 0, pz - ph / 2)
  mountEdge('linemap-edge-left', 'linemap-left', leftHw, -pw / 2, 0, pz)
  mountEdge('linemap-edge-right', 'linemap-right', rightHw, pw / 2, 0, pz)
}

/**
 * Industrial plinth anchor plate, corner hex anchor bolts, and bolted post base
 * collar flange for the standing line-map totem (strictly inside the 0.62 × 0.62 m
 * plinth footprint and skipped in Low LOD).
 */
function addStandPlinthHardware(parent: THREE.Group, mats: DisplayHardwareMats): void {
  const hw = new DisplayFrameHardware()
  // Dark perimeter reveal groove + stepped brushed stainless top anchor plate.
  hw.box('black', 0, 0, 0.0715, 0.548, 0.548, 0.003)
  hw.box('steel', 0, 0, 0.074, 0.54, 0.54, 0.008)
  // 4 corner hex anchor bolts + washers on the anchor plate.
  for (const sx of [-0.22, 0.22]) {
    for (const sy of [-0.22, 0.22]) {
      hw.screw('+z', sx, sy, 0.078, 0.0085, 0.0052, 'steel')
    }
  }
  // Bolted post base flange collar + stepped stainless sleeve around the 0.12 m square post.
  hw.box('darkSteel', 0, 0, 0.086, 0.22, 0.22, 0.016)
  for (const sx of [-0.082, 0.082]) {
    for (const sy of [-0.082, 0.082]) {
      hw.screw('+z', sx, sy, 0.094, 0.0062, 0.0044, 'steel')
    }
  }
  hw.box('steel', 0, 0, 0.103, 0.156, 0.156, 0.018)

  const plinthGroup = new THREE.Group()
  plinthGroup.name = 'linemap-plinth-hw'
  hw.flush(plinthGroup, mats, { prefix: 'linemap-plinth' })
  parent.add(plinthGroup)
}

/**
 * Line system map (线网图, 装饰): the supplied 线网示意图 on a board, or on a totem.
 *
 * The poster is **artwork**, not a drawing: `render/lineMapArt.ts` decodes
 * `src/assets/linemaps/network-map.jpg` and hands the model a quad whose UVs hold the
 * crop window that fits it to the panel (a real image is cropped, never stretched),
 * and until those pixels land `render/lineMapFace.ts`'s drawn placeholder board stands
 * in. A face with a geometry of its own is mounted through `plateOf` — the same way a
 * 广告牌 mounts its poster — and a drawn plate through `plate` at the panel's size.
 *
 * The two variants are two pieces of furniture (`sim/linemaps.ts`), both two cells wide
 * and the same board:
 *
 *   * **wall** (墙面线网图) is a framed backlit lightbox bolted flat to the local −y wall,
 *     read from one side: a housing, a steel edge frame, industrial snap-door framing
 *     hardware matching `BillboardModel.ts`, and one lit face.
 *   * **stand** (立式线网图) is a free-standing totem: a bolted plinth, a post and the
 *     same backlit lightbox with industrial snap-door framing hardware and a **lit face on
 *     each side**, so a passenger reads it from either direction down the concourse. The
 *     two faces are two planes each turned to its own side (`plate`) — never one
 *     double-sided plane, which would print the map mirrored on the back — so both read
 *     the right way round from their own side, off the one texture.
 */
function buildLineMap(ctx: ModuleContext, mod: Extract<Module, { type: 'linemap' }>): THREE.Group {
  const spec = lineMapSpec(mod.cfg?.mount)
  const g = new THREE.Group()
  const panel = { w: spec.panelW, h: spec.panelH }
  const face: PrintedFace = ctx.lineMapFace?.(mod.id, panel) ?? { material: ctx.mats.lineMapPlaceholder }

  const frameWidth = (face.geometry as THREE.PlaneGeometry | undefined)?.parameters?.width ?? panel.w
  const frameHeight = (face.geometry as THREE.PlaneGeometry | undefined)?.parameters?.height ?? panel.h
  const hwMats: DisplayHardwareMats = { darkSteel: ctx.mats.darkSteel, steel: ctx.mats.steel, black: ctx.mats.black }

  /** Mount one lit board on a face that already carries its own crop window. */
  const board = (x: number, y: number, z: number, yaw: number): THREE.Mesh => {
    const mesh = face.geometry
      ? plateOf(g, face.geometry, face.material, x, y, z, yaw)
      : plate(g, face.material, panel.w, panel.h, x, y, z, yaw)
    mesh.renderOrder = 1
    return mesh
  }

  const low = isLowDetail()
  if (spec.mount === 'stand') {
    // The totem is a two-cell run like the wall board, so it is centred on its run and
    // turned with the placement rotation: a plinth and a post under the same backlit
    // framed lightbox, printed on both sides.
    const [dx, dy] = rotateLocal(mod.rot, (mod.w - 1) / 2, 0)
    g.position.set(mod.x + 0.5 + dx, mod.y + 0.5 + dy, mod.z + 1)
    g.rotation.z = (normRot(mod.rot) * Math.PI) / 2
    const zc = spec.panelZ
    const base = zc - frameHeight / 2
    // Plinth and post, standing on the floor in the middle of the run: the board is
    // carried, not propped, so the whole piece fits the cell column it reserves.
    const plinth = new THREE.Mesh(tierPanelGeometry(0.62, 0.62, 0.07, 'z', undefined, 1), ctx.mats.darkSteel)
    plinth.position.set(0, 0, 0.035)
    g.add(plinth)
    const post = new THREE.Mesh(tierRodGeometry(0.12, 0.12, Math.max(0.1, base - 0.035), 'z'), ctx.mats.steel)
    post.position.set(0, 0, base / 2 + 0.035)
    g.add(post)
    if (!low) addStandPlinthHardware(g, hwMats)
    // Central darkSteel chassis + front/back brushed stainless steel bezel backing slabs.
    if (!low) slab(g, ctx.mats.darkSteel, 0, 0, zc, frameWidth + 0.06, STAND_CHASSIS_DEPTH, frameHeight + 0.06)
    const frontBezel = new THREE.Mesh(tierPanelGeometry(frameWidth + 0.10, STAND_BEZEL_DEPTH, frameHeight + 0.10, 'y', undefined, -1), ctx.mats.steel)
    frontBezel.position.set(0, -(STAND_CHASSIS_DEPTH / 2 + STAND_BEZEL_DEPTH / 2), zc)
    g.add(frontBezel)
    const backBezel = new THREE.Mesh(tierPanelGeometry(frameWidth + 0.10, STAND_BEZEL_DEPTH, frameHeight + 0.10, 'y', undefined, 1), ctx.mats.steel)
    backBezel.position.set(0, STAND_CHASSIS_DEPTH / 2 + STAND_BEZEL_DEPTH / 2, zc)
    g.add(backBezel)
    if (!low) {
      addLineMapFrameHardware(g, hwMats, {
        mount: 'stand',
        pw: frameWidth,
        ph: frameHeight,
        pz: zc,
        bodyPadW: 0.03,
        bodyPadH: 0.03,
        borderW: 0.05,
        borderH: 0.05,
        gasketWidth: 0.010,
        screwRadius: 0.0052,
        chassisCenterY: 0,
        chassisHalfD: STAND_CHASSIS_DEPTH / 2,
        faces: [
          { dir: '-y', faceY: -STAND_FACE_Y, seamY: -0.058, hingeY: -0.052 },
          { dir: '+y', faceY: STAND_FACE_Y, seamY: 0.058, hingeY: 0.052 },
        ],
      })
    }
    board(0, -0.06 - FACE_STAND_OFF, zc, 0).userData.lineMapFace = 'front'
    board(0, 0.06 + FACE_STAND_OFF, zc, Math.PI).userData.lineMapFace = 'back'
    return g
  }

  // The wall board: centred on its run like a billboard, hung at `panelZ`.
  const run = mod.w > 0 ? mod.w : spec.w
  if (!applyWallFace(g, mod)) {
    const [dx, dy] = rotateLocal(mod.rot, (run - 1) / 2, 0)
    g.position.set(mod.x + 0.5 + dx, mod.y + 0.5 + dy, mod.z + 1)
    g.rotation.z = (normRot(mod.rot) * Math.PI) / 2
  }
  const pz = spec.panelZ
  // Housing flat against the wall, with a steel edge frame around it — the same
  // construction a 广告牌 uses, in the map's own format.
  if (!low) slab(g, ctx.mats.darkSteel, 0, -BOARD_OFFSET, pz, frameWidth + 0.08, FRAME_DEPTH, frameHeight + 0.1)
  const wallFrame = new THREE.Mesh(tierPanelGeometry(frameWidth + 0.12, 0.04, frameHeight + 0.14, 'y', undefined, 1), ctx.mats.steel)
  wallFrame.position.set(0, -BOARD_OFFSET + FRAME_DEPTH / 2, pz)
  g.add(wallFrame)
  if (!low) {
    addLineMapFrameHardware(g, hwMats, {
      mount: 'wall',
      pw: frameWidth,
      ph: frameHeight,
      pz,
      bodyPadW: 0.04,
      bodyPadH: 0.05,
      borderW: 0.06,
      borderH: 0.07,
      gasketWidth: 0.011,
      screwRadius: 0.0056,
      chassisCenterY: -BOARD_OFFSET,
      chassisHalfD: FRAME_DEPTH / 2,
      faces: [
        { dir: '+y', faceY: -0.320, seamY: -0.364, hingeY: -0.366 },
      ],
    })
  }
  board(0, -BOARD_OFFSET + FRAME_DEPTH / 2 + FACE_STAND_OFF, pz, Math.PI).userData.lineMapFace = 'front'
  return g
}

export class LineMapModel extends PieceBuilder {
  readonly kind = 'linemap'
  build(mod: Extract<Module, { type: 'linemap' }>): THREE.Group {
    return buildLineMap(this.ctx, mod)
  }
}
