// Fence (围栏) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { PieceBuilder, drawFence } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { fenceArms, fenceArmsAgainstRails, fenceConnectionIndex, fenceSubVariant } from '../../../sim/fences.ts'
import { axisAddress } from '../../../sim/blockAxis.ts'
import type { Module } from '../../../sim/types.ts'
import { noiseBarrierVariant } from '../../../sim/noiseBarriers.ts'
import { drawRoadsideFence } from './RoadsideFence.ts'
import { drawBlueSteelFence } from './BlueSteelFence.ts'
import { NoiseBarrierModel } from './NoiseBarrierModel.ts'

/**
 * Fence (围栏, §5.2): a 1 m high, very thin metal frame around a glass panel,
 * standing through the middle of its block. One panel per cell; a dragged run
 * lays one per cell along the drag, and the rotation (R for a single, the drag
 * direction for a run) picks the main axis of a lone panel.
 *
 * Every panel is built from its neighbours, not from a fixed main axis, so all
 * joints are clean at 90°: a cell draws a half panel from its centre post to
 * each edge a fence or gate neighbour touches, and nothing toward an open edge.
 * A dead end (degree 1) or an isolated panel (degree 0, using `rot`) caps itself
 * to the far edge with an end post; a cell at an L, T or + junction has no cap,
 * so nothing overhangs past the turn. Because the geometry is derived from the
 * neighbours, dragging a new segment against an existing end regenerates that
 * end's block the moment it is committed — the old end post and overhang go.
 */
function buildFence(ctx: ModuleContext, mod: Extract<Module, { type: 'fence' }>): THREE.Group {
  const mats = ctx.mats
  const g = new THREE.Group()
  // A fence connects to another fence, to a gate's **machine** side, and to a
  // stair/escalator landing — the run's handrail reaches that cell, so the fence
  // drops its end cap and butts up to the railing instead of stopping short.
  // A gate is a machine body beside a lane, and only the machine is something a
  // run may butt into: a fence on the lane side ends at the doorway with its own
  // end post, so the opening is left open (`gateSolidFaces`). A **doorless** gate
  // is solid all round, its own half of the block being fence.
  const connections = ctx.fenceConnections ?? fenceConnectionIndex(ctx.data.modules)
  const axis = mod.axis ?? 0
  const variant = fenceSubVariant(mod)
  const joined = (du: number, dv: number): boolean => {
    if (!axis) return connections.connects(mod.x + du, mod.y + dv, mod.z, -du, -dv, mod.id, 0, variant)
    const [u, v] = axisAddress(axis, [mod.x, mod.y, mod.z], true)
    const [nx, ny] = axisAddress(axis, [u + du, v + dv, mod.z])
    return connections.connects(nx, ny, mod.z, -du, -dv, mod.id, axis, variant)
  }
  const e = joined(1, 0)
  const w = joined(-1, 0)
  const n = joined(0, 1)
  const s = joined(0, -1)
  const extraLinks = connections.crossAngleLinks(mod, mod.id)
  // A fence standing on a stair landing stops against the flight's own balustrade
  // (`railSides`) instead of running its rail, glass and end post through it.
  const arms = fenceArmsAgainstRails(fenceArms(mod.rot, { e, w, n, s }, extraLinks), axis ? undefined : connections.railSides(mod.x, mod.y, mod.z))
  const drawVariant = (target: THREE.Group, armSet: typeof arms, centrePost: boolean): void => {
    if (mod.cfg.variant === 'steel-blue') drawBlueSteelFence(target, ctx, armSet, centrePost)
    else if (mod.cfg.variant === 'road-hoop' || mod.cfg.variant === 'street-picket') drawRoadsideFence(target, ctx, armSet, mod.cfg.variant, centrePost)
    else drawFence(target, mats, armSet, centrePost, mod.cfg.variant === 'gate' || mod.cfg.variant === 'iron' ? mod.cfg.variant : 'glass')
  }
  drawVariant(g, arms, true)
  if (arms.extraLinks && arms.extraLinks.length > 0) {
    for (const link of arms.extraLinks) {
      if (link.reach <= 1e-4) continue
      const sub = new THREE.Group()
      sub.rotation.z = link.angle
      drawVariant(sub, {
        x0: 0, x1: link.reach, y0: 0, y1: 0,
        capE: false, capW: false, capN: false, capS: false,
      }, false)
      g.add(sub)
    }
  }
  // The orientation is baked into the geometry (neighbour arms + caps), so the
  // group is positioned but never rotated — a 180° turn is the same panel.
  g.position.set(mod.x + 0.5, mod.y + 0.5, mod.z + 1)
  return g
}

export class FenceModel extends PieceBuilder {
  readonly kind = 'fence'
  build(mod: Extract<Module, { type: 'fence' }>): THREE.Group {
    if (noiseBarrierVariant(mod)) return new NoiseBarrierModel(this.ctx).build(mod)
    return buildFence(this.ctx, mod)
  }
}

