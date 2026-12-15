// Swing-door builder. One piece file per piece, like every other model here: see
// PieceBuilder.ts for the shared kit.
//
// This is the **one** door in the game. Both callers build through `buildDoor`:
//
//   * the 装饰 门 piece — a doorway standing on the floor, in the six variants of
//     `sim/doors.ts`, and
//   * the 办公室 / 厕所 doorway (`render/models/pieces/RoomModel.ts`), which closes the
//     opening it cut in its own wall with the very same frame, leaves and fittings, at
//     the opening's own width.
//
// The piece is a **free-standing doorway**: a threshold plate on the floor, a post at
// each end, a head across their tops and the leaf hung between them. It carries its own
// structure, so it needs no wall behind it — it is placed on a floor tile like a 货架 —
// and it is moulded in a **local frame centred on the piece**: `x` runs along it, `z` up
// from the floor top and `y` across it, with the opening's centre plane at `y = 0`. The
// caller owns the turn that puts that frame where the door really stands.
//
// Steel and wood leaves are solid; 玻璃 uses the station's translucent glass material.
// Every fitting stands clear of the leaf's face: two surfaces a
// few millimetres apart z-fight, which shimmers as the camera moves, and the frames and
// panels that caused it are gone.

import * as THREE from 'three'
import { atLeastBalanced, isHighDetail, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { PieceBuilder, slab } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { DOOR_FRAME, doorLeafHeight, doorLeafWidths, doorOpeningWidth, doorPanelHeight, doorSpec } from '../../../sim/doors.ts'
import { normRot, rotateLocal } from '../../../sim/track.ts'
import type { DoorMaterial, Module } from '../../../sim/types.ts'

/** A door's materials: the structure that holds it up, the leaf, and its fittings. */
export interface DoorMaterials {
  /** The threshold, the two posts and the head. */
  frame: THREE.Material
  leaf: THREE.Material
  /** The timber or steel pull the leaf is opened by. */
  handle: THREE.Material
  /** Under the pull: a steel kick plate, on every door. */
  kick: THREE.Material
  /** Stainless service-door hardware, as opposed to the timber pull. */
  stainless?: boolean
}

/**
 * The materials one variant is drawn in. A shared table rather than a branch per mesh:
 * the 不锈钢 door uses satin brushed stainless throughout, including its frame and
 * hardware. The broad faces retain diffuse light under the station's lighting rig.
 * The 木 one has a warm frame around a pale timber leaf.
 */
export function doorMaterials(mats: ModuleContext['mats'], material: DoorMaterial): DoorMaterials {
  return material === 'wood'
    ? { frame: mats.wood, leaf: mats.woodLight, handle: mats.woodDark, kick: mats.steel }
    : material === 'glass'
      ? { frame: mats.binSteel, leaf: mats.glass, handle: mats.steel, kick: mats.binSteel, stainless: true }
      : { frame: mats.binSteel, leaf: mats.binSteel, handle: mats.steel, kick: mats.binSteel, stainless: true }
}

/**
 * One call's worth of `at(x, z, y)`: a point of the local door frame (along the piece,
 * up from the floor top, across it from the opening's centre) mapped into the
 * **caller's own** frame.
 *
 * `at` is what lets one builder serve both callers. Each builds into a group that already
 * carries the doorway's place and turn — the standing piece's own group, a room's a child
 * of its own — so both pass the **identity**: a member's *size* is measured in the piece's
 * frame too, and a plain point mapping would leave the run and the depth swapped on a
 * quarter-turned doorway.
 */
export type DoorFramePoint = (x: number, z: number, y: number) => [number, number, number]


/**
 * Build one standing doorway into `g`: a threshold on the floor, a post at each end of
 * `span` metres, a head across their tops, and `leaves` leaves hung between them.
 *
 * Frame and leaves are boxes, with round stainless hinge barrels: it spans
 * `span` × `panelH` and stands on `y = 0` of its own frame.
 */
export function buildDoor(
  g: THREE.Group,
  at: DoorFramePoint,
  mats: DoorMaterials,
  opts: { span: number; panelH: number; leaves: number },
): THREE.Group {
  const { span, panelH, leaves } = opts
  const { threshold, thresholdDepth, post, postDepth, head, leaf, leafSet, meetGap, kick, kickProud, studProud, handle } = DOOR_FRAME
  /** One member, placed by the local door frame and sized in metres. */
  const box = (mat: THREE.Material, x: number, z: number, y: number, w: number, h: number, d: number): THREE.Mesh =>
    slab(g, mat, ...at(x, z, y), w, d, h)
  /** Primary frame/leaf panel: full box in High/Balanced, broad ±y faces only in Low. */
  const panelBox = (mat: THREE.Material, x: number, z: number, y: number, w: number, h: number, d: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(tierPanelGeometry(w, d, h, 'y'), mat)
    mesh.position.set(...at(x, z, y))
    g.add(mesh)
    return mesh
  }

  const w = Math.max(post * 2 + 0.2, span)
  const postX = w / 2 - post / 2
  const headBottom = panelH - head

  // The structure the leaf hangs in: the threshold it stands on, a post at each end, and
  // the head that ties their tops together. This is what makes the piece free-standing —
  // it holds itself up on the floor, so it needs no wall behind it.
  panelBox(mats.frame, 0, threshold / 2, 0, w, threshold, thresholdDepth)
  panelBox(mats.frame, -postX, threshold + (headBottom - threshold) / 2, 0, post, headBottom - threshold, postDepth)
  panelBox(mats.frame, postX, threshold + (headBottom - threshold) / 2, 0, post, headBottom - threshold, postDepth)
  panelBox(mats.frame, 0, headBottom + head / 2, 0, w, head, postDepth)
  // The frame's rebate: a stop strip on each post and the head that the closed leaf seats
  // against, 16 mm proud of the post's inner face and set behind the leaf. It also hides
  // the jamb gaps so no light line runs round the leaf.
  if (isHighDetail()) {
    const stopW = 0.016, stopT = 0.012
    const stopY = leafSet - leaf / 2 - stopT / 2
    const stopH = headBottom - threshold - stopW
    for (const s of [-1, 1]) box(mats.frame, s * (w / 2 - post - stopW / 2), threshold + stopH / 2, stopY, stopW, stopH, stopT)
    box(mats.frame, 0, headBottom - stopW / 2, stopY, w - post * 2, stopW, stopT)
  }
  const hardware = mats.stainless ? mats.handle : mats.kick

  // The leaves: one slab each, meeting in the middle on a 双开, hung on their own plane a
  // hair off the opening's centre so they clear the posts they swing in.
  const leafH = doorLeafHeight(panelH)
  const widths = doorLeafWidths(doorOpeningWidth(w), leaves)
  const centres = widths.length > 1 ? [-widths[0] / 2 - meetGap / 2, widths[1] / 2 + meetGap / 2] : [0]
  for (let i = 0; i < widths.length; i++) {
    const movingStart = g.children.length
    const cx = centres[i]
    const lw = widths[i]
    const finishLeaf = (): void => {
      const pivot = new THREE.Group()
      pivot.name = 'passenger-swing-door'
      pivot.position.set(...at(cx - (i === 0 ? 1 : -1) * lw / 2, 0, leafSet))
      const pieces = g.children.slice(movingStart)
      g.add(pivot); g.updateWorldMatrix(true,true)
      for (const part of pieces) pivot.attach(part)
      const rigs = (g.userData.swingDoors ??= []) as Array<{ pivot: THREE.Group; sign: number }>
      rigs.push({pivot,sign:i === 0 ? -1 : 1})
      ;(g.userData.doors ??= []).push(pivot)
    }
    panelBox(mats.leaf, cx, threshold + leafH / 2, leafSet, lw, leafH, leaf)
    if (atLeastBalanced()) {
      const meets = i === 0 ? 1 : -1
      const last = i === widths.length - 1
      const hingeX = cx - meets * lw / 2
      const faceOf = (side: number): number => leafSet + side * (leaf / 2)
      const knuckleSegs = tierSegments(12, 6, 6)
      // Hinges: a butt hinge per 250 mm of a 2 m leaf's end quarters — three in all. Each is a
      // pair of 32 × 100 mm plates, one wrapped onto each face of the leaf at its hinge
      // edge, round a 22 mm knuckle that sits in the gap between leaf and post.
      for (const z of [threshold + 0.25, threshold + leafH / 2, threshold + leafH - 0.25]) {
        if (isHighDetail()) {
          for (const side of [-1, 1]) {
            box(hardware, hingeX + meets * 0.02, z, faceOf(side) + side * 0.0025, 0.036, 0.1, 0.005)
          }
        }
        const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.1, knuckleSegs), hardware)
        knuckle.name = 'door-hinge-knuckle'
        knuckle.rotation.x = Math.PI / 2
        knuckle.position.set(...at(hingeX, z, leafSet))
        g.add(knuckle)
      }
      // The free edge carries the hardware, set in from it like a real latch stile.
      const pullX = cx + meets * (lw / 2 - Math.min(0.07, lw / 4))
      if (!mats.stainless) {
        // The kick plate along the foot of the leaf, in steel on the wooden door too. It is
        // a plate **on** the leaf, so it stands proud of the leaf's face by its own
        // `kickProud` — two surfaces a couple of millimetres apart would z-fight.
        box(mats.kick, cx, threshold + kick / 2, leafSet + leaf / 2 + kickProud, lw - 0.02, kick, 0.008)
      }
      const roseSegs = tierSegments(20, 8, 8)
      const neckSegs = tierSegments(12, 6, 6)
      for (const side of [-1, 1]) {
        const face = faceOf(side)
        if (leaves === 1) {
          // A lever set at 1.0 m: a 54 mm round rose, a 16 mm spindle neck and a 125 mm
          // lever that points back toward the hinge, like the handle in the reference photos.
          const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.008, roseSegs), hardware)
          rose.name = 'door-lever-rose'
          rose.position.set(...at(pullX, 1, face + side * 0.004))
          g.add(rose)
          const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, handle, neckSegs), hardware)
          neck.name = 'door-lever-neck'
          neck.position.set(...at(pullX, 1, face + side * (handle / 2)))
          g.add(neck)
          box(hardware, pullX - meets * 0.0475, 1, face + side * (handle - 0.008), 0.125, 0.02, 0.016).name = 'door-lever'
        } else {
          // A pair's leaves are opened with a slim 250 mm pull on two small standoffs.
          for (const z of [0.93, 1.17]) box(hardware, pullX, z, face + side * studProud, 0.016, 0.016, 0.03)
          box(hardware, pullX, 1.05, face + side * (studProud + 0.015 + 0.007), 0.02, 0.28, 0.02).name = 'door-pull'
        }
      }
      // The lock cylinder: a 28 mm brushed rim set above the lever on the active leaf.
      if (last) {
        const lockSegs = tierSegments(16, 8, 8)
        for (const side of [-1, 1]) {
          const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, lockSegs), hardware)
          lock.name = 'door-lock-cylinder'
          lock.position.set(...at(pullX, leaves === 1 ? 1.1 : 0.8, faceOf(side) + side * 0.005))
          g.add(lock)
        }
      }
    }
    finishLeaf()
  }
  return g
}

/**
 * Free-standing door (门, 装饰): the doorway the player stands on a floor tile, so the
 * 装饰 rotation picks which way it faces. It is floor-standing like a 货架 — it needs
 * floor under it and nothing behind it — and rises from the floor top to
 * `cfg.variant`'s height (`sim/doors.ts`), one or two cells wide.
 *
 * The doorway stands on the **near edge of the block it is placed on**, not in the middle
 * of it: its own line — the plane the leaves hang in — sits a frame's half-depth *inside*
 * the `mod.x` face of the anchor cell (`EDGE_IN` below), and the piece extends one run
 * along the cell from there. A doorway belongs on
 * the line between two spaces, so a door dropped on a tile closes that tile's own leading
 * edge; the run it reserves is the cells it reaches into. The turn carries the line round
 * with the piece, so a boundary running either way can be closed.
 */
function buildStandingDoor(ctx: ModuleContext, mod: Extract<Module, { type: 'door' }>): THREE.Group {
  const spec = doorSpec(mod.cfg?.variant)
  const g = new THREE.Group()
  g.userData.staffDoorKey = mod.id
  const run = mod.w > 0 ? mod.w : spec.w
  /**
   * Where the piece's own middle must sit, measured from the anchor cell's centre: one
   * frame's half-depth in from the cell's leading edge, and `(run - 1) / 2` along it so
   * the piece fills the cells it reserves. Both are expressed in the piece's local frame
   * and turned with it, so the doorway stands on the block's edge at any rotation.
   */
  const EDGE_IN = DOOR_FRAME.postDepth / 2 - 0.5
  const [rx, ry] = rotateLocal(mod.rot, (run - 1) / 2, 0)
  const [dx, dy] = rotateLocal(mod.rot, 0, EDGE_IN)
  g.position.set(mod.x + 0.5 + rx + dx, mod.y + 0.5 + ry + dy, mod.z + 1)
  g.rotation.z = (normRot(mod.rot) * Math.PI) / 2
  // Built straight in the module's own local frame, which is already the piece's own:
  // the group above carries the cell centre, the edge and the turn.
  const at: DoorFramePoint = (x, z, y) => [x, y, z]
  return buildDoor(g, at, doorMaterials(ctx.mats, spec.material), { span: run, panelH: doorPanelHeight(mod.cfg?.height), leaves: spec.leaves })
}

export class DoorModel extends PieceBuilder {
  readonly kind = 'door'
  build(mod: Extract<Module, { type: 'door' }>): THREE.Group {
    return buildStandingDoor(this.ctx, mod)
  }
}
