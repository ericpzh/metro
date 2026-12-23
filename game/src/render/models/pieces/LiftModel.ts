// Elevator (电梯) builder. Lane E split of render/models.ts, see PieceBuilder.ts.
// The printed atlas, small fixture helpers and the secondary rig animation live
// in LiftDetail.ts.

import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { PieceBuilder, slab, plate, registerDoorLeaf, ownedMaterial, placeLocal } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { liftLandingRows, liftLevels, liftServesSide, liftSizeOf, liftStops, type LiftModule } from '../../../sim/lifts.ts'
import { solidAt } from '../../../sim/ground.ts'
import type { Module, StationData } from '../../../sim/types.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierBeamGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import { attachedExitLift, exitLiftBay, exitLiftBayHeight, exitLiftDoorTurns, type ExitLiftBay, type ExitModule } from '../../../sim/exits.ts'
import { buildExitLiftBay } from './ExitModel.ts'
import {
  LIFT_CELLS, animateLift, atlasDisc, atlasPlate, buttonCell, createLiftAnim, ledCell, liftDecals, liftFloorLabels, liftMovingParts, plateCell, rod,
  steelPanelBox, steelPanelCols, steelPanelRows,
  type AtlasCell, type LiftAnim, type LiftDecals,
} from './LiftDetail.ts'

/** Wall centre-line of the 2 × 2 小 assembly; the 大 one scales this in plan. */
const LIFT_OUTER = 0.94

/**
 * The shaft is exactly its stacked intervals, so its top cap's surface lands on
 * the floor plane above. Sink the whole piece by a centimetre so those two
 * coplanar faces do not z-fight through the slab above it. `ModuleSystem` reads
 * the group's own origin for the cabin rig, so the car sinks with the shaft.
 */
export const LIFT_FLOOR_SINK = 0.01

/** The end caps' thickness, metres: a closed plate at each end of the shaft. */
const LIFT_CAP = 0.14
/** Keep the roof cap inside the two-metre module boundary to clear adjacent blocks. */
const LIFT_CAP_PLAN = 1.98
/** 1.44 m clear carriage. */
const LIFT_INNER = 0.72
/** How far up the doorway is cut before the header closes it (metres). */
const LIFT_DOORWAY_H = 2.58
/** Glass skin plane of the glazed shaft (× plan scale); the steel frame stands inside it. */
const GLASS_PLANE = 0.982
/** Frame line of the glazed shaft's posts, mullions and ring beams (× plan scale). */
const FRAME_LINE = 0.90
/** Laminated glass thickness, metres. */
const GLASS_T = 0.012
/** Height of the rope hitch on the car's crosshead, above the car floor. */
const CAR_HITCH = 2.56
/** Counterweight frame height. */
const COUNTERWEIGHT_H = 1.15
/** Steel shaft cladding: 1×2 and 1×1 brushed panels with 14 mm dark welding seams. */
const STEEL_PANEL_OUTER = 0.988
const STEEL_PANEL_T = 0.012
const STEEL_PANEL_GAP = 0.014
const STEEL_PANEL_UNIT = 0.87
const LIFT_FOOT_CAP = 0.065

/**
 * True when `(x, y, z)` is walkable floor: solid, with nothing solid above it.
 * Asked of the **effective** ground (`solidAt`): a shaft rooted on the implicit
 * street at z = 0 (`sim/ground.ts`) really does have floor under it, so its base
 * landing gets the threshold and call panel every other landing gets, instead of
 * standing unserved.
 */
function floorAt(data: StationData, x: number, y: number, z: number): boolean {
  return solidAt(data.cells, data.modules, x, y, z) && !solidAt(data.cells, data.modules, x, y, z + 1)
}

/* ------------------------------------------------------------ face helpers */

/** Outward normal and viewer's right of a decal turned by `yaw` (see `atlasPlate`). */
function faceOf(yaw: number): { nx: number; ny: number; rx: number; ry: number; axis: 'x' | 'y' } {
  const nx = Math.round(Math.sin(yaw))
  const ny = Math.round(-Math.cos(yaw))
  return { nx, ny, rx: Math.round(Math.cos(yaw)), ry: Math.round(Math.sin(yaw)), axis: nx !== 0 ? 'x' : 'y' }
}

/** Everything a builder collects for the secondary rig. */
interface LiftRig {
  deco: LiftDecals
  anim: LiftAnim
  /** Display faces `animateLift` re-points, kept out of every static batch. */
  displays: THREE.Object3D[]
}

/**
 * A position indicator: black LED window, the nearest floor's digits and the
 * travel arrows that `animateLift` lights while the car runs.
 */
function indicator(
  parent: THREE.Object3D, mats: ModuleContext['mats'], rig: LiftRig, label: string,
  x: number, y: number, z: number, yaw: number, s = 1,
): void {
  const f = faceOf(yaw)
  const at = (out: number, right: number): [number, number] => [x + f.nx * out + f.rx * right, y + f.ny * out + f.ry * right]
  const [bx, by] = at(0.0004, 0)
  atlasPlate(parent, mats.black, LIFT_CELLS.arrowUp, 0.09 * s, 0.052 * s, bx, by, z, yaw)
  const [dx, dy] = at(0.0012, 0.017 * s)
  const digits = atlasPlate(parent, rig.deco.led, ledCell(label), 0.042 * s, 0.042 * s, dx, dy, z, yaw)
  digits.userData.liftDisplay = true
  rig.anim.displays.push(digits.geometry)
  rig.displays.push(digits)
  const [ax, ay] = at(0.0012, -0.024 * s)
  for (const up of [true, false]) {
    const lamp = atlasPlate(parent, rig.deco.led, up ? LIFT_CELLS.arrowUp : LIFT_CELLS.arrowDown, 0.032 * s, 0.032 * s, ax, ay, z, yaw)
    lamp.visible = false
    lamp.userData.liftArrow = up ? 1 : -1
    ;(up ? rig.anim.up : rig.anim.down).push(lamp)
  }
}

/** A round push button: smooth dark halo ring, brushed cap and round face disc. */
function pushButton(
  parent: THREE.Object3D, cap: THREE.Material, ring: THREE.Material, decal: THREE.Material, cell: AtlasCell,
  x: number, y: number, z: number, yaw: number, r = 0.016,
): void {
  const f = faceOf(yaw)
  const segs = tierSegments(24, 12, 8)
  const out = (d: number): [number, number] => [x + f.nx * d, y + f.ny * d]
  let [px, py] = out(0.0015)
  rod(parent, ring, r + 0.005, 0.003, px, py, z, f.axis, segs)
  ;[px, py] = out(0.004)
  rod(parent, cap, r, 0.008, px, py, z, f.axis, segs)
  ;[px, py] = out(0.0082)
  atlasDisc(parent, decal, cell, r * 0.96, px, py, z, yaw, segs)
}

/* ------------------------------------------------------------------ doors */

interface LeafSticker { mat: THREE.Material; cell: AtlasCell; w: number; h: number; z: number; innerOnly?: boolean; round?: boolean }

/** Two telescoping panels per half, running on separate depth tracks.
 * The inner panel catches the slower outer panel at the jamb; neither leaves
 * the shaft envelope. The small lap keeps the closed seam covered.
 */
const LIFT_PANEL_W = 0.378
function telescopingDoors(
  parent: THREE.Group, panel: THREE.Material, steel: THREE.Material,
  y: number, z: number, height: number, trackStep: number,
  glazed: boolean, doors: THREE.Mesh[], side?: number, landing = false,
  stripe?: THREE.Material, k = 1, sticker?: LeafSticker,
): void {
  // Stickers face the way the second track steps: outward on a landing, inward in the car.
  const facing = Math.sign(trackStep) || 1
  const stileW = 0.05 * k
  const frameD = 0.06 * k
  const innerW = (LIFT_PANEL_W - 0.10) * k
  const kickH = 0.49
  for (const sign of [-1, 1]) for (let i = 0; i < 2; i++) {
    // Meet the two inner leaves (i === 0, same Y track) flush at x = 0 with zero overlap while
    // stacking cleanly with the outer leaf (i === 1, separate Y track) at 0.68 m when open.
    const leafX = sign * (i === 0 ? LIFT_PANEL_W / 2 : 0.54) * k
    const leaf = new THREE.Mesh(
      tierPanelGeometry(
        (glazed ? LIFT_PANEL_W - 0.002 : LIFT_PANEL_W) * k,
        0.035 * k,
        glazed ? height - 0.002 : height,
        'y',
      ),
      panel,
    )
    leaf.position.set(leafX, y + i * trackStep, z)
    parent.add(leaf)
    leaf.name = landing ? 'landing-door-leaf' : 'cabin-door-leaf'
    if (atLeastBalanced()) {
      if (glazed) {
        // Non-overlapping frame members: full-height stiles flank an inner top rail and inner kickplate.
        for (const x of [-1, 1]) slab(leaf, steel, x * (LIFT_PANEL_W / 2 - 0.025) * k, 0, 0, stileW, frameD, height)
        slab(leaf, steel, 0, 0, height / 2 - 0.04, innerW, frameD, 0.08)
        slab(leaf, steel, 0, 0, -height / 2 + kickH / 2, innerW, frameD, kickH)
        if (stripe && isHighDetail()) slab(leaf, stripe, 0, (y > 0 ? 0.024 : -0.024) * k, -0.16, innerW, 0.012 * k, 0.025)
      }
      if (isHighDetail() && i === 0 && sign === -1) {
        // Recessed centre meeting-edge astragal bridging x = 0 cleanly without coplanar overlap.
        const astragal = slab(leaf, steel, (LIFT_PANEL_W / 2) * k, 0, 0, 0.004 * k, 0.028 * k, height - 0.004)
        astragal.name = 'door-astragal'
      }
      if (sticker && (!sticker.innerOnly || i === 0)) {
        const sy = facing * (0.0175 * k + 0.0015)
        const syaw = facing < 0 ? 0 : Math.PI
        if (sticker.round) {
          atlasDisc(leaf, sticker.mat, sticker.cell, sticker.h * 0.5, 0, sy, sticker.z - z, syaw, tierSegments(24, 12, 8))
        } else {
          atlasPlate(leaf, sticker.mat, sticker.cell, sticker.w * k, sticker.h, 0, sy, sticker.z - z, syaw)
        }
      }
    }
    registerDoorLeaf(leaf, sign, i === 0 ? 0.68 - LIFT_PANEL_W / 2 : 0.14, doors, side)
  }
}

/**
 * Landing doors stay on the shaft; car doors travel with the cabin (§5.1).
 *
 * A storey's doors are built on **one face** at a time: the group carries the
 * face's own y and a `bank` (1 front / local −y, 2 back / local +y), which
 * `LiftSystem` reads so a through-floor only opens the side the car was called
 * to. The leaves themselves are built at the group's origin so the same
 * geometry serves either face.
 */
function landingDoors(
  g: THREE.Group, height: number, back: boolean, panel: THREE.Material, steel: THREE.Material,
  glazed: boolean, k = 1, sticker?: LeafSticker,
): void {
  const side = back ? 1 : -1
  const landing = new THREE.Group()
  landing.name = back ? 'landing-doors-back' : 'landing-doors-front'
  landing.userData.bank = back ? 2 : 1
  landing.position.set(0, side * 0.82 * k, height)
  g.add(landing)
  const doors: THREE.Mesh[] = []
  telescopingDoors(landing, panel, steel, 0, 1.19, 2.24, side * 0.075 * k, glazed, doors, undefined, true, undefined, k, sticker)
  landing.userData.doors = doors
  const landings = (g.userData.liftLandings ??= []) as THREE.Group[]
  landings.push(landing)
}

/** The steel lift's threshold, jambs, header and call panel on one face. */
function steelLandingPortal(g: THREE.Group, height: number, back: boolean, mats: ModuleContext['mats'], k = 1, callPanel = true): void {
  const side = back ? 1 : -1
  const y = side * LIFT_OUTER * k
  landingDoors(g, height, back, mats.steel, mats.steel, false, k)
  for (const x of [-0.79, 0.79]) slab(g, mats.darkSteel, x * k, y, height + 1.16, 0.18 * k, 0.16 * k, 2.32)
  slab(g, mats.darkSteel, 0, y, height + 2.43, 1.74 * k, 0.16 * k, 0.22)
  slab(g, mats.darkSteel, 0, y - side * 0.02 * k, height + 0.03, 1.9 * k, 0.22 * k, 0.06)
  if (callPanel && atLeastBalanced()) {
    slab(g, mats.black, 0.6 * k, y + side * 0.03 * k, height + 1.35, 0.3 * k, 0.04 * k, 0.18)
    slab(g, mats.ledGreen, 0.6 * k, y + side * 0.05 * k, height + 1.35, 0.12 * k, 0.02 * k, 0.07)
  }
}

interface PortalSpec {
  /** This level's floor name, printed on the header plate and the indicator. */
  label: string
  up: boolean
  down: boolean
  /** The fire-service break-glass switch sits on the main level only. */
  fireBox: boolean
}

/**
 * A landing on one face, shared by both finishes: a stainless portal (sill
 * with its groove, jambs, header and floor plate), telescoping landing leaves —
 * glazed in stainless frames for 玻璃, solid brushed panels for 不锈钢 — each
 * carrying its warning strip, and the hall station on the right-hand jamb (LED
 * position indicator with travel arrows, up/down call buttons, key switch,
 * fire-service switch).
 */
function landingPortal(
  g: THREE.Group, L: number, back: boolean, mats: ModuleContext['mats'],
  steel: THREE.Material, panel: THREE.Material, glazed: boolean, rig: LiftRig, spec: PortalSpec, k = 1,
): void {
  const side = back ? 1 : -1
  const yaw = back ? Math.PI : 0
  const right = back ? -1 : 1
  const jambY = side * 0.93 * k
  const face = side * k
  landingDoors(g, L, back, panel, steel, glazed, k, { mat: rig.deco.decal, cell: LIFT_CELLS.doorWarning, w: 0.27, h: 0.09, z: 1.46 })
  // Keep the landing sill inside the side shaft-crossbeams (±0.94 * k) and seat the jambs
  // cleanly on top of the 7 cm sill so neither sill nor jambs z-fight at the doorway corners.
  slab(g, steel, 0, side * 0.90 * k, L + 0.035, (glazed ? 1.76 : 1.74) * k, 0.22 * k, 0.07)
  if (isHighDetail()) slab(g, mats.black, 0, side * 0.90 * k, L + 0.0705, 1.0 * k, 0.012 * k, 0.002)
  for (const x of [-0.79, 0.79]) slab(g, steel, x * k, jambY, L + 1.195, 0.18 * k, 0.14 * k, 2.25)
  slab(g, steel, 0, jambY, L + 2.45, 1.74 * k, 0.14 * k, 0.26)
  if (atLeastBalanced()) {
    atlasPlate(g, rig.deco.decal, plateCell(spec.label), 0.1, 0.1, 0, face + side * 0.001, L + 2.45, yaw)
    // Hall station on the right-hand jamb.
    const hx = right * 0.79 * k
    slab(g, steel, hx, face + side * 0.003, L + 1.22, 0.11 * k, 0.006, 0.42)
    const fy = face + side * 0.006
    indicator(g, mats, rig, spec.label, hx, fy, L + 1.36, yaw)
    if (isHighDetail()) {
      if (spec.up) pushButton(g, steel, mats.black, rig.deco.decal, LIFT_CELLS.callUp, hx, fy, L + 1.24, yaw)
      if (spec.down) pushButton(g, steel, mats.black, rig.deco.decal, LIFT_CELLS.callDown, hx, fy, L + (spec.up ? 1.16 : 1.2), yaw)
      rod(g, mats.darkSteel, 0.009, 0.006, hx, fy + side * 0.003, L + 1.07, 'y', 8)
    }
    if (spec.fireBox) {
      slab(g, steel, hx, face + side * 0.003, L + 1.86, 0.11 * k, 0.006, 0.1)
      atlasPlate(g, rig.deco.decal, LIFT_CELLS.fireBox, 0.084, 0.056, hx, fy + side * 0.0005, L + 1.86, yaw)
    }
  }
}

/**
 * Stickers on the side walls beside one landing face: the green 温馨提示 board
 * on the left wall, the accessible-lift and no-use-in-fire stickers on the
 * right, and — on glass only — a 小心玻璃 band across both. `plane` is the
 * outer face of the wall they are stuck to.
 */
function wallStickers(g: THREE.Group, deco: LiftDecals, L: number, back: boolean, k: number, plane: number, glass: boolean): void {
  if (isLowDetail()) return
  const side = back ? 1 : -1
  const right = back ? -1 : 1
  const off = plane + 0.0015
  for (const wall of [-1, 1]) {
    const x = wall * off
    const yaw = wall * Math.PI / 2
    if (glass) atlasPlate(g, deco.decal, LIFT_CELLS.cautionBand, 0.88, 0.055, x, side * 0.485 * k, L + 1.18, yaw)
    if (wall === -right) {
      atlasPlate(g, deco.decal, LIFT_CELLS.notice, 0.26, 0.325, x, side * 0.6 * k, L + 1.55, yaw)
    } else {
      atlasPlate(g, deco.decal, LIFT_CELLS.accessible, 0.18, 0.24, x, side * 0.66 * k, L + 1.55, yaw)
      atlasPlate(g, deco.decal, LIFT_CELLS.noFire, 0.135, 0.18, x, side * 0.36 * k, L + 1.55, yaw)
    }
  }
}

/**
 * A point-fixed glass spider: a hub off the frame, an X of arms behind the pane
 * and stainless bolt caps through the glass. `normal` names the wall axis, `s`
 * its sign and `u` the position along the wall.
 */
function spider(g: THREE.Group, steel: THREE.Material, normal: 'x' | 'y', s: number, u: number, z: number, k: number): void {
  if (!isHighDetail()) return
  const along = (d: number, v: number, sx: number, sy: number, sz: number): THREE.Mesh =>
    normal === 'x' ? slab(g, steel, s * d, v, z, sx, sy, sz) : slab(g, steel, v, s * d, z, sy, sx, sz)
  along(0.963 * k, u, 0.026 * k, 0.03, 0.03)
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const arm = along(0.972 * k, u, 0.006, 0.17, 0.02)
    if (normal === 'x') arm.rotation.x = a
    else arm.rotation.y = a
  }
  const out = s * (GLASS_PLANE * k + GLASS_T / 2 + 0.004)
  for (const du of [-0.06, 0.06]) for (const dz of [-0.06, 0.06]) {
    if (Math.abs(u + du) > 0.965 * k) continue
    if (normal === 'x') rod(g, steel, 0.015, 0.008, out, u + du, z + dz, 'x', 8)
    else rod(g, steel, 0.015, 0.008, u + du, out, z + dz, 'y', 8)
  }
}

/** A shaft storey that opens onto `back` really has a landing to open onto. */
/**
 * A level has a landing door when the floor a passenger stands on in front of
 * that face is real. The shaft cells themselves are usually cut out of the slab
 * above (the cabin travels through), so asking them would refuse every upper
 * level its door even though the landing row is solid.
 */
function landingFloorAt(data: StationData, mod: Extract<Module, { type: 'lift' }>, z: number, side: 'front' | 'back'): boolean {
  const rows = liftLandingRows(mod, z)
  const both = liftServesSide(mod.cfg, z, 'front') && liftServesSide(mod.cfg, z, 'back')
  const row = side === 'front' ? rows[0] : both ? rows[1] : rows[0]
  return !!row?.some(([x, y]) => floorAt(data, x, y, z))
}

function backLandingAt(data: StationData, mod: Extract<Module, { type: 'lift' }>, z: number): boolean {
  return liftServesSide(mod.cfg, z, 'back') && landingFloorAt(data, mod, z, 'back')
}

/** True when any served storey opens a back door, so the cabin needs one too. */
function hasBackLandings(data: StationData, mod: Extract<Module, { type: 'lift' }>): boolean {
  return liftLevels(mod).some((z) => backLandingAt(data, mod, z))
}

/** The moving steel cabin leaves of one face (front −1 or back +1 bank). */
function steelCabinDoors(cabin: THREE.Group, back: boolean, mats: ModuleContext['mats'], doors: THREE.Mesh[], k = 1, deco?: LiftDecals, panel: THREE.Material = mats.steel): void {
  const y = back ? (LIFT_INNER - 0.02) * k : (-LIFT_INNER + 0.02) * k
  const sticker = deco ? { mat: deco.decal, cell: LIFT_CELLS.handSticker, w: 0.08, h: 0.08, z: 1.2, round: true } : undefined
  telescopingDoors(cabin, panel, mats.steel, y, 1.24, 2.15, (back ? -0.075 : 0.075) * k, false, doors, back ? 1 : -1, false, undefined, k, sticker)
}

/** The moving glass cabin leaves of one face, frames printed onto each leaf. */
function glassCabinDoors(
  cabin: THREE.Group, back: boolean, mats: ModuleContext['mats'], steel: THREE.Material, glass: THREE.Material,
  doors: THREE.Mesh[], k = 1, deco?: LiftDecals,
): void {
  const y = back ? 0.73 * k : -0.73 * k
  const sticker = deco ? { mat: deco.decal, cell: LIFT_CELLS.handSticker, w: 0.08, h: 0.08, z: 1.2, round: true } : undefined
  telescopingDoors(cabin, glass, steel, y, 1.24, 2.15, (back ? -0.075 : 0.075) * k, true, doors, back ? 1 : -1, false, mats.psu, k, sticker)
}

/* ---------------------------------------------------------------- interior */

/**
 * The car interior shared by both styles: polished granite tile floor in a stainless border and door sills, a
 * stainless suspended ceiling with its diffuser, downlights, CCTV dome and
 * speaker, round handrails, the main car operating panel beside the front door
 * (rated-load plate, LED indicator, floor buttons, door open/close, alarm and
 * intercom) and a tilted accessible panel at hand height on the opposite wall.
 */
function cabinInterior(
  ctx: ModuleContext, cabin: THREE.Group, steel: THREE.Material, rig: LiftRig,
  labels: string[], order: number[], k: number, glassCab: boolean, anyBack: boolean,
): void {
  if (isLowDetail()) return
  const high = isHighDetail()
  const m = ctx.mats
  const { deco } = rig
  // Polished granite tiles framed by a stainless border strip.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1.36 * k, 1.36 * k), deco.floor)
  floor.position.set(0, 0, 0.1015)
  cabin.add(floor)
  if (high) {
    for (const s of [-1, 1]) {
      slab(cabin, steel, s * 0.69 * k, 0, 0.103, 0.025 * k, 1.405 * k, 0.006)
      slab(cabin, steel, 0, s * 0.69 * k, 0.103, 1.355 * k, 0.025 * k, 0.006)
    }
    for (const s of anyBack ? [-1, 1] : [-1]) {
      slab(cabin, steel, 0, s * 0.705 * k, 0.104, 1.08 * k, 0.06 * k, 0.008)
      slab(cabin, m.black, 0, s * 0.705 * k, 0.1085, 1.0 * k, 0.008 * k, 0.002)
    }
  }
  // Suspended ceiling.
  slab(cabin, steel, 0, 0, 2.35, 1.42 * k, 1.42 * k, 0.02)
  slab(cabin, m.glow, 0, 0, 2.337, 0.82 * k, 0.82 * k, 0.006)
  if (high) {
    for (const s of [-1, 1]) {
      slab(cabin, m.darkSteel, s * 0.42 * k, 0, 2.335, 0.02 * k, 0.86 * k, 0.01)
      slab(cabin, m.darkSteel, 0, s * 0.42 * k, 2.335, 0.86 * k, 0.02 * k, 0.01)
    }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      rod(cabin, m.darkSteel, 0.045, 0.004, sx * 0.56 * k, sy * 0.56 * k, 2.338, 'z', 24)
      rod(cabin, m.glow, 0.034, 0.006, sx * 0.56 * k, sy * 0.56 * k, 2.336, 'z', 24)
    }
    rod(cabin, m.white, 0.05, 0.01, -0.3 * k, 0.6 * k, 2.335, 'z', 24)
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.04, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m.black)
    dome.rotation.x = Math.PI
    dome.position.set(-0.3 * k, 0.6 * k, 2.331)
    cabin.add(dome)
    slab(cabin, m.darkSteel, 0.3 * k, 0.6 * k, 2.337, 0.1, 0.1, 0.004)
  }

  // Round handrails on returns, clear of both operating panels.
  const railSegs = tierSegments(16, 8, 6)
  const postSegs = tierSegments(16, 8, 6)
  for (const sx of [-1, 1]) {
    const y0 = sx > 0 ? -0.34 * k : -0.52 * k
    const y1 = 0.52 * k
    rod(cabin, steel, 0.018, y1 - y0, sx * 0.635 * k, (y0 + y1) / 2, 0.88, 'y', railSegs)
    for (const y of [y0, y1]) rod(cabin, steel, 0.016, 0.06 * k, sx * 0.665 * k, y, 0.88, 'x', postSegs)
  }
  if (!anyBack) {
    rod(cabin, steel, 0.018, 1.0 * k, 0, 0.635 * k, 0.88, 'x', railSegs)
    for (const x of [-0.5 * k, 0.5 * k]) rod(cabin, steel, 0.016, 0.06 * k, x, 0.665 * k, 0.88, 'y', postSegs)
  }

  // Main car operating panel on the +x wall beside the front door.
  const cy = -0.51 * k
  slab(cabin, steel, 0.685 * k, cy, glassCab ? 1.22 : 1.2, 0.03 * k, 0.22 * k, glassCab ? 2.24 : 1.3)
  const fx = 0.67 * k
  const yaw = -Math.PI / 2
  indicator(cabin, m, rig, labels[order[0]] ?? '1', fx, cy, 1.62, yaw, 1.4)
  if (!high) return
  atlasPlate(cabin, deco.decal, LIFT_CELLS.capacity, 0.165, 0.055, fx - 0.0006, cy, 1.78, yaw)
  if (glassCab) atlasPlate(cabin, deco.decal, LIFT_CELLS.inspection, 0.16, 0.08, fx - 0.0006, cy, 2.02, yaw)
  const shown = order.slice(0, 12)
  const rows = Math.ceil(shown.length / 2)
  shown.forEach((index, i) => {
    const row = Math.floor(i / 2)
    const left = i % 2 === 0
    pushButton(cabin, steel, m.black, deco.decal, buttonCell(labels[index]), fx, cy + (left ? 0.045 : -0.045), 1.46 - (rows - 1 - row) * 0.065, yaw)
  })
  const lowest = 1.46 - (rows - 1) * 0.065
  const doorZ = Math.min(1.08, lowest - 0.09)
  pushButton(cabin, steel, m.black, deco.decal, LIFT_CELLS.doorOpen, fx, cy + 0.045, doorZ, yaw)
  pushButton(cabin, steel, m.black, deco.decal, LIFT_CELLS.doorClose, fx, cy - 0.045, doorZ, yaw)
  pushButton(cabin, m.psu, m.black, deco.decal, LIFT_CELLS.bell, fx, cy + 0.045, doorZ - 0.09, yaw)
  slab(cabin, m.black, fx - 0.002, cy - 0.045, doorZ - 0.09, 0.004, 0.05, 0.05)
  for (const dz of [-0.014, 0, 0.014]) slab(cabin, steel, fx - 0.0042, cy - 0.045, doorZ - 0.09 + dz, 0.001, 0.036, 0.004)
  if (glassCab) {
    slab(cabin, m.darkSteel, fx - 0.001, cy, 0.5, 0.002, 0.14, 0.18)
    rod(cabin, steel, 0.008, 0.006, fx - 0.004, cy, 0.56, 'x', 16)
  }

  // Tilted accessible panel at hand height on the −x wall.
  if (glassCab) slab(cabin, steel, -0.69 * k, -0.12 * k, 1.04, 0.025 * k, 0.4 * k, 0.42)
  const panel = new THREE.Group()
  panel.position.set(-0.645 * k, -0.12 * k, 1.06)
  panel.rotation.y = -0.4
  cabin.add(panel)
  slab(panel, steel, 0, 0, 0, 0.06, 0.32, 0.17)
  const px = 0.0305
  indicator(panel, m, rig, labels[order[0]] ?? '1', px, 0.1, 0.04, Math.PI / 2, 1)
  const perRow = Math.max(1, Math.ceil(Math.min(order.length, 8) / 2))
  order.slice(0, 8).forEach((index, i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    pushButton(panel, steel, m.black, deco.decal, buttonCell(labels[index]), px, -0.13 + col * 0.042, 0.0 - row * 0.045, Math.PI / 2, 0.014)
  })
}

/**
 * The car's sling and roof kit, seen through the glazed shaft: stiles with
 * guide shoes on the rails, the crosshead and rope hitch, the door operator
 * above each car door, the inspection box and a low yellow balustrade.
 */
function carTop(cabin: THREE.Group, m: ModuleContext['mats'], k: number, anyBack: boolean): void {
  if (isLowDetail()) return
  const high = isHighDetail()
  for (const sx of [-1, 1]) {
    slab(cabin, m.darkSteel, sx * 0.765 * k, 0, 1.33, 0.03 * k, 0.1 * k, 2.62)
    if (high) for (const z of [0.16, 2.56]) slab(cabin, m.black, sx * 0.78 * k, 0, z, 0.03 * k, 0.07 * k, 0.1)
  }
  slab(cabin, m.darkSteel, 0, 0, 2.58, 1.53 * k, 0.1 * k, 0.12)
  for (const s of anyBack ? [-1, 1] : [-1]) {
    slab(cabin, m.darkSteel, 0, s * 0.665 * k, 2.55, 1.3 * k, 0.09 * k, 0.13)
    if (high) {
      slab(cabin, m.black, 0, s * 0.713 * k, 2.55, 1.12 * k, 0.006, 0.025)
      for (const x of [-0.56, 0.56]) rod(cabin, m.black, 0.03, 0.012, x * k, s * 0.718 * k, 2.55, 'y', 12)
    }
  }
  if (!high) return
  slab(cabin, m.darkSteel, -0.665 * k, 0.21 * k, 2.55, 0.05 * k, 0.42 * k, 0.05)
  slab(cabin, m.darkSteel, -0.665 * k, 0.42 * k, 2.535, 0.06 * k, 0.08 * k, 0.05)
  slab(cabin, m.black, 0.35 * k, -0.38 * k, 2.52, 0.16, 0.1, 0.08)
  rod(cabin, m.exitRed, 0.015, 0.02, 0.35 * k, -0.38 * k, 2.57, 'z', 10)
  const t = 0.7 * k
  if (!anyBack) {
    for (const x of [-0.45 * k, 0.15 * k, t]) rod(cabin, m.psu, 0.012, 0.24, x, t, 2.6, 'z', 8)
    for (const z of [2.61, 2.7]) rod(cabin, m.psu, 0.012, t + 0.45 * k, (t - 0.45 * k) / 2, t, z, 'x', 8)
  }
  const y1 = anyBack ? 0.45 * k : t
  for (const y of [-0.35 * k, 0.18 * k, y1]) rod(cabin, m.psu, 0.012, 0.24, t, y, 2.6, 'z', 8)
  for (const z of [2.61, 2.7]) rod(cabin, m.psu, 0.012, y1 + 0.35 * k, t, (y1 - 0.35 * k) / 2, z, 'y', 8)
}

/** Floor labels and the levels' ascending order (the button layout). */
function levelPlan(levels: number[]): { labels: string[]; order: number[] } {
  const labels = liftFloorLabels(levels)
  const order = levels.map((_, i) => i).sort((a, b) => levels[a] - levels[b])
  return { labels, order }
}

/** The ordinary fire-service level: grade when served, else the lowest. */
function mainLevel(levels: number[]): number {
  return levels.includes(0) ? 0 : Math.min(...levels)
}

/** Satin stainless, painted frame steel and machine paint minted for one build. */
function liftFinishes(ctx: ModuleContext): { steel: THREE.MeshStandardMaterial; frame: THREE.MeshStandardMaterial; machine: THREE.MeshStandardMaterial } {
  const { mats } = ctx
  const steel = ownedMaterial(ctx, createCommonStainless('satinSheet', { name: 'liftSteel', color: 0xb7bdc4 }))
  const frame = ownedMaterial(ctx, mats.darkSteel.clone())
  frame.color.setHex(0x737b84)
  frame.metalness = 0.12
  frame.roughness = 0.55
  const machine = ownedMaterial(ctx, mats.darkSteel.clone())
  machine.color.setHex(0x3f6f5a)
  machine.metalness = 0.1
  machine.roughness = 0.5
  return { steel, frame, machine }
}

/**
 * The hoistway kit both finishes share: black T-rails up the side walls, a
 * counterweight on its own rails along the −x wall roped 1:1 over a traction
 * sheave, and the machine on its bedplate under the roof. The counterweight,
 * ropes and sheave are registered on `anim` so `animateLift` drives them.
 */
function shaftMachinery(
  g: THREE.Group, mats: ModuleContext['mats'], steel: THREE.Material, frame: THREE.Material, machine: THREE.Material,
  anim: LiftAnim, H: number, k: number,
): void {
  if (isLowDetail()) return
  const high = isHighDetail()
  const top = H - LIFT_CAP
  // Stop the rails at the top cap's underside; carrying them through the plate
  // leaves dark marks visible on the lift roof.
  for (const side of [-1, 1]) {
    slab(g, mats.darkSteel, side * 0.84 * k, 0, top / 2, 0.055 * k, 0.065 * k, top).name = 'guide-rail'
    if (high) {
      for (let z = 0.4; z < top - 0.05; z += 2) {
        slab(g, steel, side * 0.88 * k, 0, z, 0.13 * k, 0.16 * k, 0.06).name = 'guide-rail-bracket'
      }
    }
  }
  const cwX = -0.815 * k
  const cwY = 0.42 * k
  for (const dy of [-0.22, 0.22]) {
    slab(g, mats.darkSteel, cwX, cwY + dy * k, top / 2, 0.03 * k, 0.022 * k, top)
    if (high) for (let z = 0.4; z < top; z += 2) slab(g, frame, -0.85 * k, cwY + dy * k, z, 0.05 * k, 0.02 * k, 0.04)
  }
  const counterweight = new THREE.Group()
  counterweight.name = 'lift-counterweight'
  counterweight.position.set(cwX, cwY, 0)
  g.add(counterweight)
  for (const dy of [-0.19, 0.19]) slab(counterweight, mats.black, 0, dy * k, COUNTERWEIGHT_H / 2, 0.05 * k, 0.025 * k, COUNTERWEIGHT_H)
  for (const z of [0.03, COUNTERWEIGHT_H - 0.03]) slab(counterweight, mats.black, 0, 0, z, 0.055 * k, 0.42 * k, 0.06)
  if (high) {
    for (let i = 0; i < 7; i++) slab(counterweight, mats.darkSteel, 0, 0, 0.145 + i * 0.142, 0.045 * k, 0.355 * k, 0.13)
  } else {
    slab(counterweight, mats.darkSteel, 0, 0, COUNTERWEIGHT_H / 2, 0.045 * k, 0.355 * k, COUNTERWEIGHT_H - 0.12)
  }
  slab(counterweight, steel, 0, 0, COUNTERWEIGHT_H + 0.025, 0.02 * k, 0.06 * k, 0.05)
  anim.counterweight = counterweight
  anim.counterweightBase = top - 0.35 - COUNTERWEIGHT_H

  const sheaveX = -0.74 * k
  const sheaveZ = top - 0.16
  const R = 0.075 * k
  const machSegs = tierSegments(16, 8, 8)
  const sheaveSegs = tierSegments(18, 8, 8)
  const ropeSegs = tierSegments(5, 4, 4)
  slab(g, frame, sheaveX, 0, top - 0.05, 0.1 * k, 1.76 * k, 0.1)
  if (high) for (const dy of [-0.045, 0.045]) slab(g, frame, sheaveX, cwY + dy * k, top - 0.13, 0.05 * k, 0.01, 0.16)
  rod(g, machine, 0.085 * k, 0.26 * k, sheaveX, 0.22 * k, sheaveZ, 'y', machSegs)
  if (high) rod(g, mats.darkSteel, 0.09 * k, 0.025 * k, sheaveX, 0.365 * k, sheaveZ, 'y', machSegs)
  slab(g, machine, sheaveX, 0.22 * k, top - 0.08, 0.06 * k, 0.12 * k, 0.04)
  const sheave = rod(g, mats.darkSteel, R, 0.06 * k, sheaveX, cwY, sheaveZ, 'y', sheaveSegs)
  sheave.name = 'lift-sheave'
  if (high) for (const s of [-1, 1]) slab(sheave, mats.psu, 0, s * (0.0305 * k), s * R * 0.5, 0.014, 0.002, R * 0.9)
  anim.sheave = sheave
  anim.sheaveRadius = R
  for (const dy of [-0.015, 0.015]) {
    const carRope = rod(g, mats.darkSteel, 0.005, 1, sheaveX + R, cwY + dy * k, 0, 'z', ropeSegs)
    carRope.name = 'lift-rope'
    anim.ropes.push({ mesh: carRope, top: sheaveZ, foot: CAR_HITCH, follows: 'cabin' })
    const cwRope = rod(g, mats.darkSteel, 0.005, 1, sheaveX - R, cwY + dy * k, 0, 'z', ropeSegs)
    cwRope.name = 'lift-rope'
    anim.ropes.push({ mesh: cwRope, top: sheaveZ, foot: COUNTERWEIGHT_H + 0.05, follows: 'counterweight' })
  }
}

/* ------------------------------------------------------------------ steel */

/**
 * An elevator (电梯). A 2 × 2 小 or 3 × 3 大 vertical shaft with a moving
 * 1.5 × 1.5 m 小 (2.25 × 2.25 m 大) cabin:
 * a steel frame and back/side walls, landing doors, a threshold and a
 * call panel at every **level** (a story's base), and a cabin whose doors
 * slide apart. The shaft is exactly the stacked stories, closed by a cap
 * at each end; the top of the last story is the cap, not a landing. Each level's
 * doorway and the cabin's headroom live in the story above it, so a fresh piece
 * is one level. Only real levels get a sill/panel — a shaft that runs past a
 * floorless level shows nothing there. The glass housing also glazes the door
 * side from above each doorway to the story's top, so an extension never leaves
 * a bare frame. The cabin group is left in
 * `userData.liftCabin` and its leaves are registered as doors, so
 * `SceneRenderer.setLifts` can travel the cabin and ease the doors from the sim
 * car state. Built in world space so one model spans every storey of the shaft;
 * the group origin is the centre of the 2 × 2 or 3 × 3 plan.
 *
 * A storey may be configured to open its cabin doors on the front, the back or
 * both faces (§5.1): each face gets its own landing portal, and the back wall
 * (and the cabin's own back wall) is cut wherever a back door stands so the
 * doorway is real and not glassed over.
 */
/**
 * Clad one steel shaft wall bay (`1.74·k` wide, `[z0, z1]` tall) with a dark
 * structural backing and modular 1×2 + 1×1 brushed stainless panels separated
 * by 14 mm welding seams.
 */
function cladSteelWall(
  g: THREE.Group, mats: ModuleContext['mats'], deco: LiftDecals,
  axis: 'x' | 'y', sign: number, z0: number, z1: number, size: number, k: number,
): void {
  if (z1 - z0 <= 0.1) return
  const bayW = 1.74 * k
  const halfBay = bayW * 0.5
  const outer = STEEL_PANEL_OUTER * k
  const backInner = 0.88 * k
  const backOuter = outer - STEEL_PANEL_T
  const backT = backOuter - backInner
  const backMid = (backInner + backOuter) * 0.5
  const panelMid = outer - STEEL_PANEL_T * 0.5
  const zMid = (z0 + z1) * 0.5
  const spanZ = z1 - z0
  if (isLowDetail()) {
    const geo = axis === 'x'
      ? tierPanelGeometry(outer - backInner, bayW, spanZ, 'x', 'low')
      : tierPanelGeometry(bayW, outer - backInner, spanZ, 'y', 'low')
    const wall = new THREE.Mesh(geo, deco.panel2x1)
    const wallMid = (backInner + outer) * 0.5
    wall.position.set(axis === 'x' ? sign * wallMid : 0, axis === 'x' ? 0 : sign * wallMid, zMid)
    wall.name = 'lift-steel-panel'
    g.add(wall)
    return
  }
  if (axis === 'x') slab(g, mats.darkSteel, sign * backMid, 0, zMid, backT, bayW, spanZ)
  else slab(g, mats.darkSteel, 0, sign * backMid, zMid, bayW, backT, spanZ)
  if (!isHighDetail()) {
    if (axis === 'x') steelPanelBox(g, deco.panel2x1, sign * panelMid, 0, zMid, STEEL_PANEL_T, bayW - STEEL_PANEL_GAP, spanZ - STEEL_PANEL_GAP, bayW, spanZ, false)
    else steelPanelBox(g, deco.panel2x1, 0, sign * panelMid, zMid, bayW - STEEL_PANEL_GAP, STEEL_PANEL_T, spanZ - STEEL_PANEL_GAP, bayW, spanZ, false)
    return
  }

  const unit = STEEL_PANEL_UNIT
  const gap = STEEL_PANEL_GAP
  const rows = steelPanelRows(z0, z1, unit)
  for (let r = 0; r < rows.length; r++) {
    const [rz0, rz1] = rows[r]
    const pz0 = rz0 + gap * 0.5
    const pz1 = rz1 - gap * 0.5
    const ph = pz1 - pz0
    if (ph <= 0.04) continue
    const cols = steelPanelCols(size, r)
    let col = 0
    for (let ci = 0; ci < cols.length; ci++) {
      const span = cols[ci]
      const u0 = -halfBay + col * unit + gap * 0.5
      const u1 = -halfBay + (col + span) * unit - gap * 0.5
      const pw = u1 - u0
      const um = (u0 + u1) * 0.5
      const zm = (pz0 + pz1) * 0.5
      const mat = span === 2 ? deco.panel2x1 : deco.panel1x1
      const flipU = ((r + ci) & 1) === 1
      if (axis === 'x') steelPanelBox(g, mat, sign * panelMid, um, zm, STEEL_PANEL_T, pw, ph, span * unit, unit, flipU)
      else steelPanelBox(g, mat, um, sign * panelMid, zm, pw, STEEL_PANEL_T, ph, span * unit, unit, flipU)
      col += span
    }
  }
}

/**
 * Steel shaft roof cap (`[H - LIFT_CAP, H]`, `capPlan × capPlan`): a recessed
 * dark structural deck (`lift-cap-top`), a four-sided dark coping rim and
 * pieced-out 1×2 + 1×1 brushed steel roof panels with 14 mm welding seams.
 */
function cladSteelRoof(
  g: THREE.Group, mats: ModuleContext['mats'], deco: LiftDecals,
  H: number, capPlan: number, size: number, k: number,
): void {
  if (isLowDetail()) {
    slab(g, mats.darkSteel, 0, 0, H - LIFT_CAP / 2, capPlan, capPlan, LIFT_CAP).name = 'lift-cap-top'
    return
  }
  const baseH = LIFT_CAP - STEEL_PANEL_T
  const topZ = H - STEEL_PANEL_T * 0.5
  slab(g, mats.darkSteel, 0, 0, H - LIFT_CAP + baseH * 0.5, capPlan, capPlan, baseH).name = 'lift-cap-top'
  const halfCap = capPlan * 0.5
  const halfBay = 0.87 * k
  const rim = halfCap - halfBay
  const rimMid = halfBay + rim * 0.5
  for (const s of [-1, 1]) {
    slab(g, mats.darkSteel, 0, s * rimMid, topZ, capPlan, rim, STEEL_PANEL_T).name = 'lift-cap-rim'
    slab(g, mats.darkSteel, s * rimMid, 0, topZ, rim, halfBay * 2, STEEL_PANEL_T).name = 'lift-cap-rim'
  }
  if (!isHighDetail()) {
    steelPanelBox(g, deco.panel2x1, 0, 0, topZ, halfBay * 2 - STEEL_PANEL_GAP, halfBay * 2 - STEEL_PANEL_GAP, STEEL_PANEL_T, halfBay * 2, halfBay * 2, false)
    return
  }
  const unit = STEEL_PANEL_UNIT
  const gap = STEEL_PANEL_GAP
  for (let r = 0; r < size; r++) {
    const y0 = -halfBay + r * unit + gap * 0.5
    const y1 = -halfBay + (r + 1) * unit - gap * 0.5
    const ph = y1 - y0
    const ym = (y0 + y1) * 0.5
    const cols = steelPanelCols(size, r)
    let col = 0
    for (let ci = 0; ci < cols.length; ci++) {
      const span = cols[ci]
      const x0 = -halfBay + col * unit + gap * 0.5
      const x1 = -halfBay + (col + span) * unit - gap * 0.5
      const pw = x1 - x0
      const xm = (x0 + x1) * 0.5
      const mat = span === 2 ? deco.panel2x1 : deco.panel1x1
      steelPanelBox(g, mat, xm, ym, topZ, pw, ph, STEEL_PANEL_T, span * unit, unit, ((r + ci) & 1) === 1)
      col += span
    }
  }
}

function buildLift(ctx: ModuleContext, mod: Extract<Module, { type: 'lift' }>, hasExitBay: boolean): THREE.Group {
  const mats = ctx.mats
  const g = new THREE.Group()
  const size = liftSizeOf(mod)
  const k = size / 2
  g.position.set(mod.x + k, mod.y + k, mod.from.z + 1 - LIFT_FLOOR_SINK)
  if (mod.rot) g.rotation.z = (mod.rot * Math.PI) / 2

  // The shaft is **exactly the stacked floor intervals**, closed by a cap at each
  // end. A story serves the level at its **base**: that level's landing door (and
  // the cabin's headroom) live in the story above it, so the top of the last story
  // is a cap, not a landing. Stacking a story therefore adds a level at its base
  // and moves the top cap up.
  const stops = liftStops(mod)
  const levels = liftLevels(mod)
  const stories = Math.max(0, stops.length - 1)
  const ceiling = Math.abs(mod.to.z - mod.from.z)
  const H = ceiling
  const top = H - LIFT_CAP
  const anyBack = hasBackLandings(ctx.data, mod)
  const storyTop = (i: number): number => stops[i + 1] - mod.from.z
  const portalFits = (L: number, hi: number): boolean => L + LIFT_DOORWAY_H <= hi + 1e-6
  const portalAt = (z: number, side: 'front' | 'back'): boolean => liftServesSide(mod.cfg, z, side) && landingFloorAt(ctx.data, mod, z, side)
  const outer = LIFT_OUTER * k
  // The cap and the foot ring stay inside the plan they close: the 2 × 2 小
  // footprint keeps its old 1.98 m plate, the 3 × 3 大 one gets 2.97 m.
  const capPlan = LIFT_CAP_PLAN * k
  const ringDepth = 0.27 * k
  const ringOffset = size / 2 - ringDepth / 2 - 0.005
  const ringWidth = 2 * ringOffset + ringDepth
  const ringLength = 2 * ringOffset - ringDepth
  const { labels, order } = levelPlan(levels)
  const rig: LiftRig = { deco: liftDecals(ctx), anim: createLiftAnim(levels.map((z) => z - mod.from.z), labels), displays: [] }
  const { steel, frame, machine } = liftFinishes(ctx)

  // Four corner posts stop beneath the roof cap so no face is coplanar with it;
  // every wall bay is clad with unstretched 1×2 and 1×1 brushed panels over a
  // recessed dark backing so the 14 mm welding seams read cleanly.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const post = new THREE.Mesh(tierBeamGeometry(0.14 * k, 0.14 * k, top, 'z'), mats.darkSteel)
      post.position.set(sx * outer, sy * outer, top / 2)
      g.add(post)
    }
  }
  if (anyBack) {
    for (let i = 0; i < stories; i++) {
      const z = stops[i]
      const L = z - mod.from.z
      const hi = Math.min(storyTop(i), top)
      const lo = portalAt(z, 'back') ? Math.max(L, L + LIFT_DOORWAY_H) : L
      cladSteelWall(g, mats, rig.deco, 'y', 1, lo, hi, size, k)
    }
  } else {
    cladSteelWall(g, mats, rig.deco, 'y', 1, 0, top, size, k)
  }
  for (let i = 0; i < stories; i++) {
    const z = stops[i]
    const L = z - mod.from.z
    const hi = Math.min(storyTop(i), top)
    const lo = portalAt(z, 'front') ? Math.max(L, L + LIFT_DOORWAY_H) : L
    cladSteelWall(g, mats, rig.deco, 'y', -1, lo, hi, size, k)
  }
  cladSteelWall(g, mats, rig.deco, 'x', -1, 0, top, size, k)
  cladSteelWall(g, mats, rig.deco, 'x', 1, 0, top, size, k)

  // A stainless landing portal with its hall station at every level with a
  // doorway below its story's top, on each face the level opens onto. The
  // ground landing inside an exit's lift bay keeps the bay's own plain portal.
  const main = mainLevel(levels)
  const lowestLevel = Math.min(...levels)
  const highestLevel = Math.max(...levels)
  for (const z of levels) {
    const L = z - mod.from.z
    const i = stops.indexOf(z)
    const hi = i >= 0 && i < stories ? storyTop(i) : ceiling
    if (!portalFits(L, hi)) continue
    for (const side of ['front', 'back'] as const) {
      if (!portalAt(z, side)) continue
      const back = side === 'back'
      if (z === 0 && hasExitBay) {
        steelLandingPortal(g, L, back, mats, k, false)
        continue
      }
      landingPortal(g, L, back, mats, steel, steel, false, rig, {
        label: labels[levels.indexOf(z)] ?? '1',
        up: z < highestLevel,
        down: z > lowestLevel,
        fireBox: z === main,
      }, k)
      wallStickers(g, rig.deco, L, back, k, STEEL_PANEL_OUTER * k, false)
    }
  }
  shaftMachinery(g, mats, steel, frame, machine, rig.anim, H, k)

  // Welded 1×2 + 1×1 roof cap over the top; low foot ring tucked beneath the
  // 7 cm doorway sill at the foot.
  cladSteelRoof(g, mats, rig.deco, H, capPlan, size, k)
  if (atLeastBalanced()) {
    for (const y of [-ringOffset, ringOffset]) slab(g, mats.darkSteel, 0, y, LIFT_FOOT_CAP / 2, ringWidth, ringDepth, LIFT_FOOT_CAP).name = 'lift-cap-bottom'
    for (const x of [-ringOffset, ringOffset]) slab(g, mats.darkSteel, x, 0, LIFT_FOOT_CAP / 2, ringDepth, ringLength, LIFT_FOOT_CAP).name = 'lift-cap-bottom'
  }

  // The cabin: floor, roof, sides, with telescoping door panels on each face it
  // serves. Its local origin is the cabin floor, so the renderer only sets z.
  const cabin = new THREE.Group()
  g.add(cabin)
  g.userData.liftCabin = cabin
  slab(cabin, steel, 0, 0, 0.05, 1.5 * k, 1.5 * k, 0.1)
  slab(cabin, steel, 0, 0, 2.42, 1.54 * k, 1.54 * k, 0.12)
  slab(cabin, steel, -LIFT_INNER * k, 0, 1.24, 0.06 * k, 1.44 * k, 2.32)
  slab(cabin, steel, LIFT_INNER * k, 0, 1.24, 0.06 * k, 1.44 * k, 2.32)
  // Brushed wall panels: recessed seams, a dark kick plate and a top frieze.
  if (isHighDetail()) {
    for (const sx of [-1, 1]) {
      const x = sx * (LIFT_INNER - 0.032) * k
      for (const y of [-0.24, 0.24]) slab(cabin, mats.darkSteel, x, y * k, 1.23, 0.004, 0.008, 2.2)
      slab(cabin, mats.darkSteel, x, 0, 0.17, 0.004, 1.4 * k, 0.12)
      slab(cabin, mats.darkSteel, x, 0, 2.27, 0.004, 1.4 * k, 0.01)
    }
  }
  cabinInterior(ctx, cabin, steel, rig, labels, order, k, false, anyBack)
  carTop(cabin, mats, k, anyBack)
  const doors: THREE.Mesh[] = []
  if (anyBack) {
    steelCabinDoors(cabin, true, mats, doors, k, rig.deco, steel)
  } else {
    // Back wall with a full-width mirror above the handrail.
    slab(cabin, steel, 0, LIFT_INNER * k, 1.24, 1.5 * k, 0.06 * k, 2.32)
    if (isHighDetail()) {
      for (const x of [-0.5, 0.5]) slab(cabin, mats.darkSteel, x * k, (LIFT_INNER - 0.032) * k, 1.23, 0.008, 0.004, 2.2)
      slab(cabin, mats.darkSteel, 0, (LIFT_INNER - 0.032) * k, 0.17, 1.4 * k, 0.004, 0.12)
    }
    if (atLeastBalanced()) plate(cabin, mats.screen, 0.9 * k, 1.2 * k, 0, (LIFT_INNER - 0.04) * k, 1.55, Math.PI)
  }
  steelCabinDoors(cabin, false, mats, doors, k, rig.deco, steel)
  g.userData.doors = doors
  g.userData.liftAnim = rig.anim
  g.userData.liftMoving = liftMovingParts(rig.anim, rig.displays)
  return g
}

/* ------------------------------------------------------------------ glass */

/**
 * Glazed station lift (§5.1), with the same shaft and animated car contract.
 *
 * A painted steel frame — corner posts, a centre mullion on each side wall,
 * ring beams at every glass seam and a roof grid — stands inside a skin of
 * point-fixed laminated glass held by stainless spiders. The car runs on black
 * T-rails with a counterweight on its own rails along the −x wall, roped 1:1
 * over a traction sheave hung under the roof beside its machine. Manifestation
 * stripes and stickers dress the glass at every landing.
 */
function buildGlassLift(ctx: ModuleContext, mod: Extract<Module, { type: 'lift' }>, hasExitBay: boolean): THREE.Group {
  const { mats } = ctx
  const { steel, frame, machine } = liftFinishes(ctx)
  const glass = ownedMaterial(ctx, mats.glass.clone())
  glass.opacity = 0.2
  glass.depthWrite = false
  const g = new THREE.Group()
  const size = liftSizeOf(mod)
  const k = size / 2
  g.position.set(mod.x + k, mod.y + k, mod.from.z + 1 - LIFT_FLOOR_SINK)
  g.rotation.z = ((mod.rot ?? 0) * Math.PI) / 2
  // Exactly the stacked floor intervals, closed by a cap at each end. Each story
  // serves the level at its base, so the door side is glazed from above that
  // level's doorway to the story's top.
  const stops = liftStops(mod)
  const levels = liftLevels(mod)
  const stories = Math.max(0, stops.length - 1)
  const ceiling = Math.abs(mod.to.z - mod.from.z)
  const H = ceiling
  const top = H - LIFT_CAP
  const capPlan = LIFT_CAP_PLAN * k
  const ringDepth = 0.27 * k
  const ringOffset = size / 2 - ringDepth / 2 - 0.005
  const ringWidth = 2 * ringOffset + ringDepth
  const ringLength = 2 * ringOffset - ringDepth
  const anyBack = hasBackLandings(ctx.data, mod)
  const storyTop = (i: number): number => stops[i + 1] - mod.from.z
  const portalFits = (L: number, hi: number): boolean => L + LIFT_DOORWAY_H <= hi + 1e-6
  const portalAt = (z: number, side: 'front' | 'back'): boolean => liftServesSide(mod.cfg, z, side) && landingFloorAt(ctx.data, mod, z, side)
  const P = FRAME_LINE * k
  const G = GLASS_PLANE * k
  const { labels, order } = levelPlan(levels)
  const rig: LiftRig = { deco: liftDecals(ctx), anim: createLiftAnim(levels.map((z) => z - mod.from.z), labels), displays: [] }
  const anim = rig.anim

  // Glass bands: every storey is split into equal panes no taller than 2.6 m.
  const bands: Array<[number, number]> = []
  for (let i = 0; i < stories; i++) {
    const L = stops[i] - mod.from.z
    const hi = storyTop(i)
    const n = Math.max(1, Math.ceil((hi - L) / 2.6))
    for (let j = 0; j < n; j++) bands.push([L + ((hi - L) * j) / n, L + ((hi - L) * (j + 1)) / n])
  }
  if (bands.length === 0) bands.push([0, H])
  const spiderRows = (b: number, t: number): number[] => (t - b > 0.8 ? [b + 0.3, t - 0.3] : [(b + t) / 2])

  // Frame: corner posts on their stainless feet, roof ring and the machine beam.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const post = new THREE.Mesh(tierBeamGeometry(0.1 * k, 0.1 * k, top, 'z'), frame)
      post.position.set(sx * P, sy * P, top / 2)
      post.name = 'shaft-post'
      g.add(post)
      if (atLeastBalanced()) slab(g, steel, sx * LIFT_OUTER * k, sy * LIFT_OUTER * k, 0.04, 0.16 * k, 0.16 * k, 0.08)
    }
    if (atLeastBalanced()) {
      slab(g, frame, sx * P, 0, top - 0.05, 0.08 * k, 1.7 * k, 0.1).name = 'shaft-crossbeam'
      slab(g, frame, 0, sx * P, top - 0.05, 1.7 * k, 0.08 * k, 0.1).name = 'shaft-crossbeam'
    }
  }
  // Side walls: centre mullion (inset 2 mm from ring-beam X faces), ring beams, two panes per band.
  for (const sx of [-1, 1]) {
    if (atLeastBalanced()) {
      slab(g, frame, sx * P, 0, top / 2, 0.076 * k, 0.06 * k, top)
      slab(g, steel, sx * (G + GLASS_T / 2 + 0.003), 0, 0.075, 0.006, 1.92 * k, 0.15)
    }
    for (const [b, t0] of bands) {
      const t = Math.min(t0, top)
      if (t - b <= 0.1) continue
      if (atLeastBalanced()) slab(g, frame, sx * P, 0, b + 0.05, 0.08 * k, 1.7 * k, 0.1).name = 'shaft-crossbeam'
      for (const sy of [-1, 1]) {
        const pane = new THREE.Mesh(tierPanelGeometry(GLASS_T, 0.95 * k, t - b - 0.03, 'x'), glass)
        pane.position.set(sx * G, sy * 0.485 * k, (b + t) / 2)
        pane.name = 'shaft-glass'
        g.add(pane)
      }
      for (const z of spiderRows(b, t)) for (const u of [-P, 0, P]) spider(g, steel, 'x', sx, u, z, k)
    }
  }
  // The door side (front, local −y) and the back wall are glazed story by story:
  // a story whose landing opens on a face is cut open at the doorway (the leaves
  // and header fill it) and glassed from above it to the story's top, so an
  // extension never leaves a bare frame in the door side.
  const storyGlass = (side: 'front' | 'back', s: number): void => {
    for (let i = 0; i < stories; i++) {
      const z = stops[i]
      const L = z - mod.from.z
      const hi = storyTop(i)
      const lo = portalAt(z, side) ? Math.max(L, L + LIFT_DOORWAY_H) : L
      if (hi - lo <= 0.1) continue
      const n = Math.max(1, Math.ceil((hi - lo) / 2.6))
      for (let j = 0; j < n; j++) {
        const b = lo + ((hi - lo) * j) / n
        const t = Math.min(lo + ((hi - lo) * (j + 1)) / n, top)
        if (t - b <= 0.1) break
        const pane = new THREE.Mesh(tierPanelGeometry(1.92 * k, GLASS_T, t - b - 0.03, 'y'), glass)
        pane.position.set(0, s * G, (b + t) / 2)
        pane.name = 'shaft-glass'
        g.add(pane)
        if (atLeastBalanced()) slab(g, frame, 0, s * P, b + 0.05, 1.7 * k, 0.08 * k, 0.1).name = 'shaft-crossbeam'
        for (const zz of spiderRows(b, t)) for (const u of [-P, P]) spider(g, steel, 'y', s, u, zz, k)
      }
    }
  }
  storyGlass('front', -1)
  storyGlass('back', 1)
  if (atLeastBalanced() && !portalAt(stops[0], 'back')) slab(g, steel, 0, G + GLASS_T / 2 + 0.003, 0.075, 1.92 * k, 0.006, 0.15)

  shaftMachinery(g, mats, steel, frame, machine, anim, H, k)

  // Landings, their stickers and the red manifestation stripes on the glass.
  const main = mainLevel(levels)
  const lowestLevel = Math.min(...levels)
  const highestLevel = Math.max(...levels)
  for (const z of levels) {
    const L = z - mod.from.z
    const i = stops.indexOf(z)
    const hi = i >= 0 && i < stories ? storyTop(i) : ceiling
    if (atLeastBalanced() && L + 1.2 < top) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const dz of [0.95, 0.985]) {
        slab(g, mats.exitRed, sx * (G + GLASS_T / 2 + 0.002), sy * 0.485 * k, L + dz, 0.002, 0.93 * k, 0.012)
      }
      for (const [side, s] of [['front', -1], ['back', 1]] as const) {
        if (portalAt(z, side)) continue
        for (const dz of [0.95, 0.985]) slab(g, mats.exitRed, 0, s * (G + GLASS_T / 2 + 0.002), L + dz, 1.88 * k, 0.002, 0.012)
      }
    }
    if (!portalFits(L, hi)) continue
    // The story glass covers above the doorway; the portal itself is frame + leaves.
    for (const side of ['front', 'back'] as const) {
      if (!portalAt(z, side)) continue
      const back = side === 'back'
      if (z === 0 && hasExitBay) {
        steelLandingPortal(g, L, back, mats, k, false)
        continue
      }
      landingPortal(g, L, back, mats, steel, glass, true, rig, {
        label: labels[levels.indexOf(z)] ?? '1',
        up: z < highestLevel,
        down: z > lowestLevel,
        fireBox: z === main,
      }, k)
      wallStickers(g, rig.deco, L, back, k, G + GLASS_T / 2 + 0.002, true)
    }
  }
  // Closed caps at the shaft's two ends, both inside the interval: a plate over
  // the top and a low ring tucked beneath the doorway sill at the foot.
  slab(g, steel, 0, 0, H - LIFT_CAP / 2, capPlan, capPlan, LIFT_CAP).name = 'lift-cap-top'
  if (atLeastBalanced()) {
    for (const y of [-ringOffset, ringOffset]) slab(g, steel, 0, y, LIFT_FOOT_CAP / 2, ringWidth, ringDepth, LIFT_FOOT_CAP).name = 'lift-cap-bottom'
    for (const x of [-ringOffset, ringOffset]) slab(g, steel, x, 0, LIFT_FOOT_CAP / 2, ringDepth, ringLength, LIFT_FOOT_CAP).name = 'lift-cap-bottom'
  }

  // The car: glazed walls in a stainless frame, the shared interior and the car-top kit.
  const cabin = new THREE.Group()
  g.add(cabin)
  g.userData.liftCabin = cabin
  const cabinDoors: THREE.Mesh[] = []
  g.userData.doors = cabinDoors
  slab(cabin, steel, 0, 0, 0.05, 1.5 * k, 1.5 * k, 0.1)
  slab(cabin, steel, 0, 0, 2.42, 1.54 * k, 1.54 * k, 0.12)
  for (const x of [-0.72 * k, 0.72 * k]) {
    if (atLeastBalanced()) {
      for (const y of [-0.72 * k, 0.72 * k]) slab(cabin, steel, x, y, 1.24, 0.055 * k, 0.055 * k, 2.32)
    }
    const sideGlass = new THREE.Mesh(tierPanelGeometry(0.025 * k, 1.38 * k, 2.12, 'x'), glass)
    sideGlass.position.set(x, 0, 1.3)
    sideGlass.name = 'cabin-glass'
    cabin.add(sideGlass)
    slab(cabin, steel, x, 0, 0.2, 0.055 * k, 1.385 * k, 0.2)
    if (atLeastBalanced()) slab(cabin, steel, x, 0, 2.3, 0.055 * k, 1.385 * k, 0.12)
  }
  cabinInterior(ctx, cabin, steel, rig, labels, order, k, true, anyBack)
  carTop(cabin, mats, k, anyBack)
  // Stainless fascia across the car door head, inside the leaves' track.
  if (atLeastBalanced()) for (const s of anyBack ? [-1, 1] : [-1]) slab(cabin, steel, 0, s * 0.625 * k, 2.36, 1.44 * k, 0.02 * k, 0.09)
  if (anyBack) {
    glassCabinDoors(cabin, true, mats, steel, glass, cabinDoors, k, rig.deco)
  } else {
    const backGlass = new THREE.Mesh(tierPanelGeometry(1.38 * k, 0.025 * k, 2.12, 'y'), glass)
    backGlass.position.set(0, 0.72 * k, 1.3)
    backGlass.name = 'cabin-glass'
    cabin.add(backGlass)
    slab(cabin, steel, 0, 0.72 * k, 0.2, 1.385 * k, 0.055 * k, 0.2)
    if (atLeastBalanced()) slab(cabin, steel, 0, 0.72 * k, 2.3, 1.385 * k, 0.055 * k, 0.12)
  }
  glassCabinDoors(cabin, false, mats, steel, glass, cabinDoors, k, rig.deco)
  g.userData.liftAnim = anim
  g.userData.liftMoving = liftMovingParts(anim, rig.displays)
  return g
}

/**
 * Bright 3D door-direction arrow(s) placed just outside each open elevator
 * doorway (front `local -y` and/or back `local +y`) pointing outward onto the
 * landing apron. Used for placement/extension previews and hover/selection
 * overlays.
 */
export function buildLiftDoorDirectionArrows(
  mod: LiftModule,
  data: StationData,
  mat: THREE.Material,
  preview: boolean,
  exit?: ExitModule,
  bay?: ExitLiftBay,
): THREE.Group | null {
  const size = liftSizeOf(mod)
  const k = size / 2
  const fromZ = Math.min(mod.from.z, mod.to.z)
  const toZ = Math.max(mod.from.z, mod.to.z)
  const ceiling = toZ - fromZ
  const stops = liftStops(mod)
  const levels = liftLevels(mod)
  const stories = Math.max(0, stops.length - 1)
  const hasExitBay = !!(exit && bay && exitLiftBayHeight(mod) > 0)

  const configured: Array<{ level: number; side: 'front' | 'back' }> = []
  for (const level of levels) {
    const localZ = level - fromZ
    const stopIndex = stops.indexOf(level)
    const storyTop = stopIndex >= 0 && stopIndex < stories ? stops[stopIndex + 1] - fromZ : ceiling
    if (localZ + LIFT_DOORWAY_H > storyTop + 1e-6) continue
    for (const side of ['front', 'back'] as const) {
      if (!liftServesSide(mod.cfg, level, side)) continue
      if (level === 0 && hasExitBay && exitLiftDoorTurns(exit!, mod, bay!, side).length === 0) continue
      configured.push({ level, side })
    }
  }
  if (configured.length === 0) return null

  let targets = configured
  if (!(preview && levels.length === 1)) {
    const served = configured.filter(({ level, side }) => landingFloorAt(data, mod, level, side))
    if (served.length > 0) targets = served
  }

  const arrow = new THREE.Group()
  arrow.name = 'preview-direction-arrow'
  for (const { level, side } of targets) {
    const dir = side === 'back' ? 1 : -1
    const arrowZ = (level - fromZ) + LIFT_FLOOR_SINK + 0.32
    const shaft = slab(arrow, mat, 0, dir * (k + 0.48), arrowZ, 0.18, 0.52, 0.08)
    shaft.name = 'preview-direction-arrow'
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 4), mat)
    head.name = 'preview-direction-arrow'
    head.position.set(0, dir * (k + 0.95), arrowZ)
    if (dir < 0) head.rotation.z = Math.PI
    arrow.add(head)
  }
  return arrow
}

export class LiftModel extends PieceBuilder {
  readonly kind = 'lift'
  build(mod: Extract<Module, { type: 'lift' }>): THREE.Group {
    const { ctx } = this
    const bayHeight = exitLiftBayHeight(mod)
    const exit = bayHeight ? modelNeighbours(ctx, 'exit').find((candidate): candidate is ExitModule =>
      candidate.type === 'exit' && !!exitLiftBay(candidate, mod) &&
      (ctx.preview || attachedExitLift(candidate, modelNeighbours(ctx, 'lift'))?.id === mod.id)) : undefined
    const bay = exit && exitLiftBay(exit, mod)
    const model = mod.cfg.style === 'steel' ? buildLift(ctx, mod, !!bay) : buildGlassLift(ctx, mod, !!bay)
    // The car and counterweight move as rigid bodies: collapse their static
    // same-material parts so a detailed interior costs a handful of draws.
    const cabin = model.userData.liftCabin as THREE.Object3D | undefined
    if (cabin) batchStaticParts(cabin)
    const anim = model.userData.liftAnim as LiftAnim | undefined
    if (anim?.counterweight) batchStaticParts(anim.counterweight)
    animateLift(model, 0, 0)
    // The committed cladding belongs to the exit. A proposed lift extension
    // still draws that same shell on its ghost without editing the placed exit.
    if (ctx.preview && exit && bay) {
      const shell = placeLocal(new THREE.Group(), exit)
      buildExitLiftBay(ctx, exit, shell, bay, bayHeight, exitLiftDoorTurns(exit, mod, bay), mod.id)
      model.attach(shell)
    }
    if (ctx.preview) {
      const arrow = buildLiftDoorDirectionArrows(mod, ctx.data, ctx.mats.ledGreen, true, exit, bay ?? undefined)
      if (arrow) {
        arrow.traverse(part => {
          if ((part as THREE.Mesh).isMesh) {
            part.userData.previewOpacity = 0.90
            part.userData.previewTint = 0x48e08a
            part.userData.previewBlockedTint = 0xff4b42
          }
        })
        model.add(arrow)
      }
    }
    return model
  }
}
