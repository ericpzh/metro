// Advertisement lightbox (广告牌) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { isHighDetail, isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import { PieceBuilder, applyWallFace, slab, plateOf } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { billboardSpec, posterFor } from '../../../sim/billboards.ts'
import { normRot, rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

/* -------------------------------------------------------- wall decoration */

/**
 * Advertisement lightbox (广告牌): a framed, lit poster bolted flat to the wall
 * on the module's local −y face, so the 装饰 rotation picks which wall it hangs
 * on. Its lit face turns into the room (+y). The variant (`sim/billboards.ts`)
 * fixes the run length and the panel's shape: a one-cell landscape, a two-cell
 * 标准 or 大横版, a three-cell 长幅, a tall portrait or a square.
 *
 * The artwork is the module's own `cfg.poster`, frozen at placement — the panel
 * prints one real poster and never changes, so a row of billboards is a row of
 * different campaigns rather than a wall of flicker. `ctx.ads.adFace` crops
 * the image to fill the panel, and `userData.adPoster` names
 * the slug the face shows (what the picker and the tests read).
 */
function buildBillboard(ctx: ModuleContext, mod: Extract<Module, { type: 'billboard' }>): THREE.Group {
  const spec = billboardSpec(mod.cfg.variant)
  const poster = posterFor(mod.cfg.poster)
  const low = isLowDetail(), high = isHighDetail()
  const g = new THREE.Group()
  // Place the group at the run's centre and turn it with the placement rotation,
  // so the poster hangs on the local −y wall for every variant and run length.
  if (!applyWallFace(g, mod)) {
    const [dx, dy] = rotateLocal(mod.rot, (mod.w - 1) / 2, 0)
    g.position.set(mod.x + 0.5 + dx, mod.y + 0.5 + dy, mod.z + 1)
    g.rotation.z = (normRot(mod.rot) * Math.PI) / 2
  }
  const { panelW: pw, panelH: ph, panelZ: pz } = spec
  // Slim backlit housing flat against the wall (y = -0.50), with a thin steel edge frame.
  // Total body depth is 7 cm (y ∈ [-0.50, -0.43]), with bezel & fasteners reaching y = -0.421.
  if (!low) slab(g, ctx.mats.darkSteel, 0, -0.47, pz, pw + 0.08, 0.06, ph + 0.2)
  const frontFrame = new THREE.Mesh(tierPanelGeometry(pw + 0.12, 0.02, ph + 0.24, 'y', undefined, 1), ctx.mats.steel)
  frontFrame.position.set(0, -0.44, pz)
  g.add(frontFrame)

  if (!low) {
    // Industrial slim backlit lightbox frame details: stepped hinged stainless bezel strictly outside
    // the poster aperture (`pw × ph`), recessed dark EPDM gasket, corner miters & security screws,
    // perimeter door parting gap, barrel hinges, quarter-turn cam locks, cooling louver banks,
    // right-flank LED-driver access hatch + conduit gland, and wall-mount cleats.
    // Outer envelope stays strictly within x ∈ [±(pw+0.12)/2], z ∈ [pz ± (ph+0.24)/2], y ∈ [-0.50, -0.421].
    const hw = new DisplayFrameHardware()
    const borderW = 0.06
    const borderH = 0.12
    const outerHalfW = pw / 2 + borderW
    const outerHalfH = ph / 2 + borderH
    const bodyHalfW = pw / 2 + 0.04
    const bodyHalfH = ph / 2 + 0.10
    const frontFaceY = -0.430
    const bezelProud = 0.0065 // front bezel face reaches y = -0.4235 (screws/locks reach -0.4209)
    const screwFaceY = frontFaceY + bezelProud

    // 1. Front stepped snap-door bezel with recessed inner EPDM gasket & corner miters.
    hw.frameBezelWithMiters('+y', 0, frontFaceY, pz, pw, ph, borderW, borderH, bezelProud, {
      railBucket: 'steel',
      gasketWidth: 0.011,
      gasketProud: 0.0036,
      outerInset: 0.003,
      screwRadius: 0.0056,
    })
    // Dark outer perimeter reveal shadow lip around the stepped stainless door face.
    hw.faceBox('darkSteel', '+y', 0, frontFaceY, pz + outerHalfH - 0.0015, 0, 0, 0.0018, outerHalfW * 2 - 0.004, 0.003, 0.0036)
    hw.faceBox('darkSteel', '+y', 0, frontFaceY, pz - outerHalfH + 0.0015, 0, 0, 0.0018, outerHalfW * 2 - 0.004, 0.003, 0.0036)

    if (high) {
      // Scale-adaptive perimeter fasteners & modular frame expansion splices on wider/taller panels.
      const hScrewSpans = Math.max(2, Math.round(pw / 1.15))
      for (let i = 1; i < hScrewSpans; i++) {
        const sx = -pw / 2 + (i * pw) / hScrewSpans
        hw.screw('+y', sx, screwFaceY, pz + ph / 2 + borderH * 0.52, 0.0052, 0.0020)
        hw.screw('+y', sx, screwFaceY, pz - ph / 2 - borderH * 0.52, 0.0052, 0.0020)
      }
      const vScrewSpans = Math.max(2, Math.round(ph / 1.05))
      for (let i = 1; i < vScrewSpans; i++) {
        const sz = pz - ph / 2 + (i * ph) / vScrewSpans
        for (const sx of [-1, 1]) {
          hw.screw('+y', sx * (pw / 2 + borderW * 0.56), screwFaceY, sz, 0.0050, 0.0020)
        }
      }
      // Modular extrusion splice grooves on wide/giant top & bottom bezels (never crossing poster).
      if (pw >= 2.2) {
        const splices = pw >= 4.4 ? [-pw / 3, 0, pw / 3] : [0]
        for (const sx of splices) {
          hw.faceBox('black', '+y', sx, frontFaceY, pz + ph / 2 + borderH * 0.54, 0, 0, bezelProud + 0.0007, 0.003, borderH - 0.016, 0.0014)
          hw.faceBox('black', '+y', sx, frontFaceY, pz - ph / 2 - borderH * 0.54, 0, 0, bezelProud + 0.0007, 0.003, borderH - 0.016, 0.0014)
        }
      }
    }

    // 2. Door-to-chassis parting shadow gap around all 4 edges right behind the front steel frame (y = -0.450).
    hw.seam('+z', 0, -0.4525, pz + bodyHalfH, bodyHalfW * 2 - 0.012, 0.0035)
    hw.seam('-z', 0, -0.4525, pz - bodyHalfH, bodyHalfW * 2 - 0.012, 0.0035)
    hw.seam('-x', -bodyHalfW, -0.4525, pz, 0.0035, bodyHalfH * 2 - 0.012)
    hw.seam('+x', bodyHalfW, -0.4525, pz, 0.0035, bodyHalfH * 2 - 0.012)

    // 3. Door hinges & quarter-turn cam locks (tucked inside outerHalfW/outerHalfH on chassis flanks).
    const portrait = pw < ph * 0.85
    if (portrait) {
      // Portrait lightbox: hinged along the left vertical edge, cam locks along right bezel & flank.
      const hingeCount = Math.max(2, Math.min(4, Math.round(ph / 0.55)))
      for (let i = 0; i < hingeCount; i++) {
        const frac = hingeCount === 1 ? 0 : (i / (hingeCount - 1) - 0.5) * 0.68
        const hz = pz + frac * ph
        hw.cyl('darkSteel', -bodyHalfW - 0.007, -0.456, hz, 0.0055, 0.044, 'z', 8)
        hw.cyl('steel', -bodyHalfW - 0.007, -0.456, hz, 0.0036, 0.062, 'z', 8)
      }
      for (const frac of [-0.26, 0.26]) {
        hw.camLock('+y', pw / 2 + borderW * 0.56, screwFaceY, pz + frac * ph, 0.0082, 0.0022)
      }
    } else {
      // Landscape / square / giant lightbox: top barrel hinges + bottom recessed cam locks.
      const hingeCount = Math.max(2, Math.min(6, Math.round(pw / 1.15) + 1))
      for (let i = 0; i < hingeCount; i++) {
        const frac = hingeCount === 1 ? 0 : (i / (hingeCount - 1) - 0.5) * 0.78
        const hx = frac * pw
        hw.cyl('darkSteel', hx, -0.456, pz + bodyHalfH + 0.007, 0.0055, 0.056, 'x', 8)
        hw.cyl('steel', hx, -0.456, pz + bodyHalfH + 0.007, 0.0036, 0.076, 'x', 8)
      }
      const lockCount = Math.max(2, Math.min(5, Math.round(pw / 1.35) + 1))
      for (let i = 0; i < lockCount; i++) {
        const frac = lockCount === 1 ? 0 : (i / (lockCount - 1) - 0.5) * 0.70
        const lx = frac * pw
        hw.camLock('+y', lx, screwFaceY, pz - ph / 2 - borderH * 0.52, 0.0085, 0.0022)
        hw.camLock('-z', lx, -0.464, pz - bodyHalfH, 0.0060, 0.0028)
      }
    }

    // 4. Top & bottom cooling louver vent banks + underside weep holes (clear of front frame & wall cleats).
    const ventBanks = pw >= 4.2 ? 4 : pw >= 2.2 ? 3 : pw >= 1.25 ? 2 : 1
    const bankW = Math.min(0.68, (pw * 0.72) / ventBanks)
    const ventSlots = high ? 3 : 2
    for (let i = 0; i < ventBanks; i++) {
      const bx = ventBanks === 1 ? 0 : (-0.5 + (i + 0.5) / ventBanks) * (pw * 0.82)
      hw.louverBank('+z', bx, -0.471, pz + bodyHalfH, bankW, 0.028, ventSlots, { orient: 'horizontal', proud: 0.0042 })
      hw.louverBank('-z', bx, -0.471, pz - bodyHalfH, bankW, 0.028, ventSlots, { orient: 'horizontal', proud: 0.0042 })
      // Small dark underside condensation drain / weep slots beside each intake bank.
      if (high) hw.faceBox('black', '-z', bx, -0.456, pz - bodyHalfH, 0, 0, 0.0014, 0.022, 0.005, 0.0028)
    }

    // 5. Right-flank LED-driver / ballast access hatch + conduit gland, and left-flank cooling louvers.
    const hatchH = Math.max(0.24, Math.min(0.46, ph * 0.44))
    const hatchZ = pz - Math.min(ph * 0.14, 0.24)
    hw.accessHatch('+x', bodyHalfW, -0.473, hatchZ, 0.036, hatchH, {
      hingeSide: 'left',
      hinges: 2,
      locks: 1,
      proud: 0.0042,
      pullHandle: false,
    })
    if (high) {
      hw.cableGland('+x', bodyHalfW, -0.475, hatchZ - hatchH / 2 - 0.042, 0.008, 0.010)
      hw.screw('+x', bodyHalfW, -0.460, hatchZ - hatchH / 2 - 0.042, 0.0036, 0.0022)
    }
    // Upper right-flank nameplate & vent grille on taller lightboxes.
    if (ph >= 0.85) {
      hw.louverBank('+x', bodyHalfW, -0.473, pz + ph * 0.26, 0.034, Math.min(0.36, ph * 0.28), high ? 7 : 3, { orient: 'horizontal', proud: 0.0042 })
      if (high) hw.nameplate('+x', bodyHalfW, -0.473, hatchZ + hatchH / 2 + 0.055, 0.032, 0.044, 0.0022)
    }
    // Left-flank cooling louvers.
    const sideBanks = ph >= 2.2 ? 3 : ph >= 1.0 ? 2 : 1
    const sideBankH = Math.min(0.42, (ph * 0.64) / sideBanks)
    for (let i = 0; i < sideBanks; i++) {
      const bz = sideBanks === 1 ? pz : pz + (-0.5 + (i + 0.5) / sideBanks) * (ph * 0.68)
      const slots = Math.max(high ? 5 : 2, Math.round(sideBankH * (high ? 22 : 10)))
      hw.louverBank('-x', -bodyHalfW, -0.473, bz, 0.034, sideBankH, slots, { orient: 'horizontal', proud: 0.0042 })
    }

    // 6. Bolted rear wall-mount standoff brackets along the y = -0.50 wall plane (strictly inside outerHalfW/H).
    const cleatCount = Math.max(2, Math.min(5, Math.round(pw / 1.5) + 1))
    for (let i = 0; i < cleatCount; i++) {
      const cx = cleatCount === 1 ? 0 : (-0.5 + (i + 0.5) / cleatCount) * (pw * 0.86)
      for (const sz of [-1, 1]) {
        const bz = pz + sz * (bodyHalfH + 0.008)
        hw.box('steel', cx, -0.493, bz, 0.082, 0.014, 0.016)
        if (high) hw.cyl('steel', cx, -0.483, bz + sz * 0.002, 0.0055, 0.006, 'y', 6)
      }
    }
    const sideCleats = ph >= 2.2 ? 3 : 2
    for (let i = 0; i < sideCleats; i++) {
      const cz = sideCleats === 2
        ? pz + (i === 0 ? -(bodyHalfH - 0.065) : (bodyHalfH - 0.065))
        : pz + (-0.5 + (i + 0.5) / sideCleats) * (ph * 0.84)
      for (const sx of [-1, 1]) {
        hw.box('steel', sx * (bodyHalfW + 0.008), -0.493, cz, 0.016, 0.014, 0.054)
        if (high) hw.cyl('steel', sx * (bodyHalfW + 0.008), -0.483, cz, 0.0048, 0.006, 'y', 6)
      }
    }

    hw.flush(
      g,
      { darkSteel: ctx.mats.darkSteel, steel: ctx.mats.steel, black: ctx.mats.black },
      { prefix: 'billboard-frame' },
    )
  }

  // The artwork fills the panel with a centred crop, without stretching.
  const face = ctx.ads.adFace(poster.slug, pw, ph)
  const ad = plateOf(g, face.geometry, face.material, 0, -0.426, pz, Math.PI)
  ad.renderOrder = 1
  ad.userData.adPoster = poster.slug
  g.userData.adScreen = ad
  return g
}

export class BillboardModel extends PieceBuilder {
  readonly kind = 'billboard'
  build(mod: Extract<Module, { type: 'billboard' }>): THREE.Group {
    return buildBillboard(this.ctx, mod)
  }
}

