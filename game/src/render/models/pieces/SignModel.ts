// Wayfinding sign (指示牌) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { isHighDetail, isLowDetail, tierPanelGeometry, tierRodGeometry } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, modelCeilingLocal, slab, plate, placeLocal } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { mountedSignBoards, signBoardsOf, signBoardsPanel, signMountSpec, signStyleFor } from '../../../sim/sign.ts'
import type { SignBoards, SignLayout, SignPanelSize } from '../../../sim/sign.ts'
import type { Module } from '../../../sim/types.ts'
import { BOOTH_SIGN_PANEL_Z, WALL_SIGN_STAND_OFF } from '../../../sim/boothSigns.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

/* ----------------------------------------------------------------- sign */

/** How deep the hung board's own dark body is, metres. */
const BOARD_T = 0.08

/**
 * Wayfinding sign (指示牌, 装饰), in the two mounts `sim/sign.ts` describes:
 *
 *  * **吊挂** (`cfg.mount` absent or `ceiling`) — a lit directional board hung by two
 *    rods from the storey ceiling, readable from both faces. The floor top is the
 *    local origin and the ceiling slab is one storey up (`LEVEL_STEPS`, 4 m = local
 *    z 3.0), which is exactly what `ceilingMountMissing` required before the piece
 *    could be placed. `placeLocal` turns the board with the placement rotation, so
 *    R aims it along the concourse or across it.
 *  * **墙面** (`cfg.mount: 'wall'`) — the same board bolted flat to the wall on the
 *    piece's local −y face, at the eye height `SIGN_WALL_PANEL_Z` names, read from the
 *    room it faces. It hangs on nothing and so carries no rods or housing; its printed
 *    sheet sits 3 mm proud of the wall. Its wall is the placement rotation's, exactly
 *    as a 广告牌's is, so
 *    `autofaceWallMount` can turn it and the rule that asks for backing and the model
 *    that draws the panel agree about which way it faces.
 *
 * Either way the panel is **cut to the content the mount carries**
 * (`mountedSignBoards` → `signBoardsPanel`): a wide board is a wide panel, and
 * on the hung board — the one that mounts both faces — a short back prints on the same
 * panel as a long front, while a wall board is sized to its 正面 alone however long a
 * back its `cfg` still carries.
 *
 * The two faces of a **hung** sign are **two boards** (§5.8): 正面 (`cfg.front`) is the
 * panel's left face and 背面 (`cfg.back`) its right, and each prints its own list,
 * drawn by `render/signFace.ts` from the module's own document, with the line shields
 * reading the live station document. Neither is mirrored for the other: a plate is
 * turned `π` from its neighbour (`plate`'s yaw), which is precisely what leaves
 * both right way up for the passenger each one faces — so text and arrows on the
 * back read correctly from behind without any redrawing of the plate. A **wall**
 * board has one face: the wall is behind it, so `cfg.back` is not read at all.
 *
 * A face with nothing on it is **not** mounted at all. The hung sign's black lightbox
 * shows through on its unprinted back; a wall sign shows the wall behind its sheet.
 */
function buildSign(ctx: ModuleContext, mod: Extract<Module, { type: 'sign' }>): THREE.Group {
  const g = new THREE.Group()
  // A sign with neither face composed — a save written before a board was a
  // document, or one that lost its own — prints the station's default board on the
  // **front** rather than a blank face, which is the board `toState` backfills it
  // with. The front is the one face that is never allowed to be empty: a sign with
  // nothing on either side has no message to show.
  const spec = signMountSpec(mod.cfg.mount)
  // The boards the **mount** actually mounts: a wall board is 正面 alone, so a stray back
  // in the document can neither widen its steel nor shift its plate (`mountedSignBoards`).
  const boards = mountedSignBoards(mod.cfg.mount, signBoardsOf(mod.cfg, ctx.data))
  const panel = signBoardsPanel(boards)
  // A **hung** board rides just under the surface it hangs from (`hangCeilingLocal`): the slab
  // over its cell, or the line the player aimed at — its own 0.65 m of rod and plate, so a board
  // under a 4 m ceiling hangs where it always did and still hugs a taller one. The **wall** board
  // is bolted at `panelZ` as it always was.
  if (spec.hung) mountHangingSign(ctx, mod, boards, panel, modelCeilingLocal(ctx, mod) - SIGN_HANG, g)
  else if (spec.mount === 'bracket') {
    const bracket = new THREE.Group()
    const length = 0.12
    const z = spec.panelZ
    slab(g, ctx.mats.darkSteel, 0, -0.487, z, 0.16, 0.014, panel.h)
    slab(g, ctx.mats.darkSteel, 0, -0.436, z, 0.076, 0.088, panel.h - 0.08)
    slab(g, ctx.mats.darkSteel, 0, -0.386, z, 0.102, 0.012, panel.h - 0.044)
    if (!isLowDetail()) {
      const hardware = new DisplayFrameHardware()
      hardware.box('black', 0, -0.497, z, 0.158, 0.006, panel.h - 0.002)
      hardware.box('steel', 0, -0.478, z, 0.148, 0.004, panel.h - 0.012)
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
          hardware.screw('+y', side * 0.056, -0.476, z + end * (panel.h / 2 - 0.025), 0.006)
          hardware.screw(side < 0 ? '-x' : '+x', side * 0.051, -0.386, z + end * (panel.h / 2 - 0.06), 0.0032)
        }
        hardware.box('black', side * 0.039, -0.439, z, 0.002, 0.068, panel.h - 0.128)
        for (const end of [-1, 1]) {
          hardware.box('darkSteel', side * 0.044, -0.44, z + end * (panel.h / 2 - 0.055), 0.014, 0.076, 0.018)
        }
      }
      hardware.flush(g, { black: ctx.mats.black, steel: ctx.mats.steel, darkSteel: ctx.mats.darkSteel }, { prefix: 'sign-wall-bracket' })
    }
    mountHangingSign(ctx, mod, boards, panel, spec.panelZ, bracket)
    bracket.rotation.z = Math.PI / 2
    bracket.position.y = -0.5 + length + panel.w / 2
    g.add(bracket)
  }
  else mountWallSign(ctx, mod, boards, panel, mod.cfg.boothId ? BOOTH_SIGN_PANEL_Z : spec.panelZ, g)
  return g
}

/**
 * The board's centre, in metres, below the surface a **hung** board hangs from: the drop its own
 * rods and ceiling plate make, so a board sits close under the slab rather than a metre down.
 */
const SIGN_HANG = 0.65

/**
 * The **hung** board: two rods up to the ceiling plate, a dark steel frame around a
 * black lightbox, and one lit plate per composed face.
 *
 * The rods are spaced to the board's own width, so a wide sign hangs from two rods
 * that really are under it.
 */
function mountHangingSign(
  ctx: ModuleContext,
  mod: Extract<Module, { type: 'sign' }>,
  boards: SignBoards,
  panel: SignPanelSize,
  /** The panel's centre above the floor top, metres (`signMountSpec`). */
  zc: number,
  g: THREE.Group,
): void {
  const W = panel.w
  const H = panel.h
  const low = isLowDetail(), high = isHighDetail()
  const ceiling = modelCeilingLocal(ctx, mod)
  const rodX = Math.max(0.22, W / 2 - 0.35)
  const rodMat = signStyleFor(ctx.data.cityStyle).rodFinish === 'darkSteel' ? ctx.mats.darkSteel : ctx.mats.steel
  const rodBottom = zc + H / 2
  const rodTop = ceiling - 0.04
  const rodXs = [-rodX, rodX]
  const rodHw = low ? null : new DisplayFrameHardware()
  for (let i = 0; mod.cfg.mount !== 'bracket' && i < rodXs.length; i++) {
    const x = rodXs[i]!
    const rod = new THREE.Mesh(tierRodGeometry(0.05, 0.05, rodTop - rodBottom, 'z'), rodMat)
    rod.position.set(x, 0, (rodBottom + rodTop) / 2)
    rod.name = `sign-rod-${i}`
    g.add(rod)
    if (!low) {
      const plateH = 0.04 - CEILING_MOUNT_CLEARANCE
      slab(g, ctx.mats.darkSteel, x, 0, ceiling - CEILING_MOUNT_CLEARANCE - plateH / 2, 0.16, 0.16, plateH)
      if (rodTop - rodBottom > 0.06) {
        rodHw!.ceilingMountHardware(x, 0, ceiling, 0.16, 0.16, 0.04, 0.05, rodBottom, 'rod')
      }
    }
  }
  rodHw?.flush(
    g,
    { darkSteel: ctx.mats.darkSteel, steel: ctx.mats.steel, black: ctx.mats.black, rod: rodMat },
    { prefix: 'sign-rod-bolts', rodMeshName: 'sign-rod-hardware' },
  )
  // Panel body: a dark steel frame around a black lightbox.
  const body = new THREE.Mesh(tierPanelGeometry(W, BOARD_T, H, 'y'), ctx.mats.darkSteel)
  body.position.set(0, 0, zc)
  g.add(body)
  if (!low) slab(g, ctx.mats.black, 0, 0, zc, W - 0.03, BOARD_T + 0.012, H - 0.03)

  if (!low) {
    // Industrial sign lightbox frame details strictly within |y| <= 0.046 (flush with the black
    // lightbox interior, 6 mm clear behind the ±0.052 printed sign plates) and within ±4.5 mm on ends/bottom.
    const hw = new DisplayFrameHardware()
    const halfW = W / 2
    const halfH = H / 2
    const halfT = BOARD_T / 2 // 0.040
    const plateW = W - 0.06
    const plateH = H - 0.06
    const bezelProud = 0.0026 // bezel outer face at ±0.0426; corner screws add 0.0033 -> ±0.0459 <= 0.0460

    // 1. Front (+y) and back (-y) stepped outer bezel rails, dark inner gasket, miters & screws.
    for (const face of ['-y', '+y'] as const) {
      const sign = face === '-y' ? -1 : 1
      const faceY = sign * halfT
      hw.frameBezelWithMiters(face, 0, faceY, zc, plateW, plateH, 0.03, 0.03, bezelProud, {
        railBucket: 'darkSteel',
        gasketWidth: 0.0055,
        gasketProud: 0.0018,
        outerInset: 0.002,
        miterSeams: true,
        cornerScrews: true,
        screwRadius: 0.0036,
      })
      // Brushed stainless edge trim strips inlaid along the 2 mm outer reveal step.
      hw.faceBox('steel', face, 0, faceY, zc + halfH - 0.001, 0, 0, 0.0014, W - 0.008, 0.002, 0.0028)
      hw.faceBox('steel', face, 0, faceY, zc - halfH + 0.001, 0, 0, 0.0014, W - 0.008, 0.002, 0.0028)
      if (high) {
        // Scale-adaptive intermediate bezel fasteners & modular splice grooves on wider signs.
        const screwY = faceY + sign * bezelProud
        const spans = Math.max(2, Math.round(W / 0.85))
        for (let i = 1; i < spans; i++) {
          const sx = -halfW + (i * W) / spans
          hw.screw(face, sx, screwY, zc + halfH - 0.014, 0.0034, 0.0018)
          hw.screw(face, sx, screwY, zc - halfH + 0.014, 0.0034, 0.0018)
        }
        if (W >= 2.1) {
          for (const sx of W >= 3.0 ? [-W / 4, 0, W / 4] : [0]) {
            hw.faceBox('black', face, sx, faceY, zc + halfH - 0.014, 0, 0, bezelProud + 0.0005, 0.0024, 0.020, 0.0010)
            hw.faceBox('black', face, sx, faceY, zc - halfH + 0.014, 0, 0, bezelProud + 0.0005, 0.0024, 0.020, 0.0010)
          }
        }
      }
    }

    // 2. Continuous center clamshell parting seam around top, bottom, left, and right walls.
    hw.seam('+z', 0, 0, zc + halfH, W - 0.012, 0.0040)
    hw.seam('-z', 0, 0, zc - halfH, W - 0.012, 0.0040)
    hw.seam('-x', -halfW, 0, zc, 0.0040, H - 0.012)
    hw.seam('+x', halfW, 0, zc, 0.0040, H - 0.012)

    // 3. Top exhaust cooling louvers (between & outboard of the rods) + power conduit gland.
    const louverSlots = high ? 4 : 2
    const centerClear = rodX * 2 - 0.18
    if (centerClear >= 0.24) {
      const centerBanks = centerClear >= 1.45 ? 2 : 1
      const bankW = Math.min(0.46, (centerClear - 0.14) / centerBanks)
      for (let i = 0; i < centerBanks; i++) {
        const bx = centerBanks === 1 ? 0 : (-0.5 + (i + 0.5) / centerBanks) * (centerClear * 0.72)
        hw.louverBank('+z', bx, 0, zc + halfH, bankW, 0.052, louverSlots, { orient: 'horizontal', proud: 0.0040 })
      }
    }
    const outerClear = halfW - rodX - 0.10
    if (outerClear >= 0.14) {
      const obW = Math.min(0.22, outerClear - 0.04)
      const obX = rodX + 0.08 + obW / 2
      hw.louverBank('+z', -obX, 0, zc + halfH, obW, 0.052, louverSlots, { orient: 'horizontal', proud: 0.0040 })
      hw.louverBank('+z', obX, 0, zc + halfH, obW, 0.052, louverSlots, { orient: 'horizontal', proud: 0.0040 })
    }
    if (high) hw.cableGland('+z', Math.max(0.08, rodX - 0.11), 0, zc + halfH, 0.009, 0.011)

    // 4. Bottom intake cooling louvers + underside quarter-turn release cam locks + weep slots.
    const botBanks = W >= 2.6 ? 3 : W >= 1.55 ? 2 : 1
    const botBankW = Math.min(0.44, (W * 0.56) / botBanks)
    for (let i = 0; i < botBanks; i++) {
      const bx = botBanks === 1 ? 0 : (-0.5 + (i + 0.5) / botBanks) * (W * 0.66)
      hw.louverBank('-z', bx, 0, zc - halfH, botBankW, 0.052, louverSlots, { orient: 'horizontal', proud: 0.0040 })
      if (high) hw.faceBox('black', '-z', bx, 0.026, zc - halfH, 0, 0, 0.0012, 0.018, 0.005, 0.0024)
    }
    const lockXs = W >= 2.4 ? [-W * 0.36, 0, W * 0.36] : [-Math.min(0.32, W * 0.28), Math.min(0.32, W * 0.28)]
    for (const lx of lockXs) {
      hw.camLock('-z', lx, 0, zc - halfH, 0.0075, 0.0028)
    }

    // 5. End caps (total X growth <= 8.1 mm so bounds.size.x stays strictly inside W + 0.01):
    // Left end-cap (-x): hinged LED ballast access hatch + ground screw.
    hw.accessHatch('-x', -halfW, 0, zc + 0.015, 0.052, 0.21, {
      hingeSide: 'right',
      hinges: 2,
      locks: 1,
      proud: 0.0018,
    })
    hw.screw('-x', -halfW, 0, zc - 0.145, 0.0036, 0.0016)
    // Right end-cap (+x): cooling louver vent grille + brushed stainless serial nameplate.
    hw.louverBank('+x', halfW, 0, zc + 0.065, 0.052, 0.16, high ? 6 : 3, { orient: 'horizontal', proud: 0.0026 })
    if (high) {
      hw.nameplate('+x', halfW, 0, zc - 0.085, 0.048, 0.062, 0.0016)
      hw.screw('+x', halfW, 0, zc - 0.150, 0.0036, 0.0016)
    }

    hw.flush(
      g,
      { darkSteel: ctx.mats.darkSteel, steel: ctx.mats.steel, black: ctx.mats.black },
      { prefix: 'sign-frame' },
    )
  }
  // The lit faces, each drawn the right way up and carrying **its own** board: the
  // left face is 正面, the right is 背面, and the two yaws are what turn each plate
  // toward the passenger it serves.
  for (const [y, yaw, face, layout, bg] of [
    [BOARD_T / 2 + 0.012, Math.PI, 'left', boards.front, boards.frontBg],
    [-BOARD_T / 2 - 0.012, 0, 'right', boards.back, boards.backBg],
  ] as const) {
    // A face with nothing to print is left as the model's own black panel rather
    // than hanging a blank lit plate — which is what the back of a one-sided sign
    // is, and what the piece's own dark lightbox already looks like.
    if (!signFaceHasInk(layout, face)) continue
    const mat = ctx.signFace ? ctx.signFace(mod.id, layout, face, panel, bg) : ctx.mats.signFace
    const mesh = plate(g, mat, W - 0.06, H - 0.06, 0, y, zc, yaw)
    mesh.renderOrder = 1
  }
}

/**
 * The **wall** board: its printed sheet sits just off the local −y wall at eye height,
 * with 正面 on the one face a passenger can read. There is no housing behind it.
 *
 * The wall is its only backing; omitting the steel body keeps the sign close to the
 * wall while leaving the room in front of it clear.
 */
function mountWallSign(
  ctx: ModuleContext,
  mod: Extract<Module, { type: 'sign' }>,
  boards: SignBoards,
  panel: SignPanelSize,
  /** The panel's centre above the floor top, metres (`SIGN_WALL_PANEL_Z`). */
  zc: number,
  g: THREE.Group,
): void {
  const W = panel.w
  const H = panel.h
  if (mod.cfg.boothId) {
    // The booth header is the backing: attach only the printed sheet (§5.8).
    if (!signFaceHasInk(boards.front, 'left')) return
    const mat = ctx.signFace ? ctx.signFace(mod.id, boards.front, 'left', panel, boards.frontBg) : ctx.mats.signFace
    const sheet = plate(g, mat, W, H, 0, -0.5 + WALL_SIGN_STAND_OFF, zc, Math.PI)
    sheet.renderOrder = 1
    return
  }
  // 正面, facing into the room. The wall itself backs this plate; a box here would
  // stand proud of the wall and obscure adjacent equipment in a narrow passage.
  if (!signFaceHasInk(boards.front, 'left')) return
  const mat = ctx.signFace ? ctx.signFace(mod.id, boards.front, 'left', panel, boards.frontBg) : ctx.mats.signFace
  const mesh = plate(g, mat, W, H, 0, -0.5 + WALL_SIGN_STAND_OFF, zc, Math.PI)
  mesh.renderOrder = 1
}

/** True when any component of `layout` prints on `face`. */
function signFaceHasInk(layout: SignLayout, face: 'left' | 'right'): boolean {
  return layout.some((c) => c.side === 'both' || c.side === face)
}

export class SignModel extends PieceBuilder {
  readonly kind = 'sign'
  build(mod: Extract<Module, { type: 'sign' }>): THREE.Group {
    const group = placeLocal(buildSign(this.ctx, mod), mod)
    if (mod.cfg.mount === 'wall' && mod.cfg.boothId) {
      group.position.x += mod.cfg.boothOffset?.x ?? 0
      group.position.y += mod.cfg.boothOffset?.y ?? 0
    }
    const face = mod.cfg.bracketFace
    if (mod.cfg.mount === 'bracket' && face) {
      const angle = face.turn * Math.PI / 2
      group.rotation.z = angle
      group.position.set(mod.x + face.x - Math.sin(angle) * 0.5, mod.y + face.y + Math.cos(angle) * 0.5, mod.z + 1 + face.lift)
    } else if (mod.cfg.mount === 'bracket' && mod.cfg.bracketOffset) {
      group.position.x += mod.cfg.bracketOffset.x
      group.position.y += mod.cfg.bracketOffset.y
    }
    return group
  }
}
