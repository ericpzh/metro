import * as THREE from 'three'
import { PieceBuilder } from '../PieceBuilder.ts'
import { buildBridgeNoiseBarrier } from './BridgeNoiseBarrier.ts'
import { buildBridgeRailing } from './BridgeRailing.ts'
import { bridgeBarrierTop } from '../../../sim/structures.ts'
import { fenceConnectionIndex } from '../../../sim/fences.ts'
import { noiseBarrierCaps, noiseBarrierVariant, noiseBarrierOffset } from '../../../sim/noiseBarriers.ts'
import type { Module } from '../../../sim/types.ts'

/** Replace a narrow post geometry with a 3-sided open-ended tube matching its bounding box. */
function replaceWithLowTube(mesh: THREE.Mesh): void {
  mesh.geometry.computeBoundingBox()
  const box = mesh.geometry.boundingBox!
  const size = box.getSize(new THREE.Vector3())
  const axis = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z'
  const low = new THREE.CylinderGeometry(1, 1, 1, 3, 1, true)
  if (axis === 'x') low.rotateZ(Math.PI / 2)
  if (axis === 'z') low.rotateX(Math.PI / 2)
  low.computeBoundingBox()
  const bounds = low.boundingBox!
  const extent = bounds.getSize(new THREE.Vector3())
  const centre = bounds.getCenter(new THREE.Vector3())
  low.translate(-centre.x, -centre.y, -centre.z)
  low.scale(size.x / extent.x, size.y / extent.y, size.z / extent.z)
  const target = box.getCenter(new THREE.Vector3())
  low.translate(target.x, target.y, target.z)
  mesh.geometry.dispose()
  mesh.geometry = low
}

/** A ground-standing metre of the bridge's barrier, using the same geometry. */
export class NoiseBarrierModel extends PieceBuilder {
  readonly kind = 'fence'
  build(mod: Extract<Module, { type: 'fence' }>): THREE.Group {
    const g = new THREE.Group()
    const variant = noiseBarrierVariant(mod) ?? 'sound-barrier'
    const base = variant === 'bridge-railing' ? 0.55 : 0.5
    const connections = this.ctx.fenceConnections ?? fenceConnectionIndex(this.ctx.data.modules)
    const caps = noiseBarrierCaps(mod, connections.fencesAt)
    if (variant === 'bridge-railing') buildBridgeRailing(g, this.ctx.mats, 1, 0, false, caps)
    else buildBridgeNoiseBarrier(g, this.ctx.mats, 1, 0, bridgeBarrierTop(variant), false, [], caps)
    if (this.isLow) {
      g.traverse(mesh => { if (mesh instanceof THREE.Mesh && mesh.name === 'bridge-barrier-post') replaceWithLowTube(mesh) })
    }
    const [dx, dy] = noiseBarrierOffset(mod.rot)
    g.position.set(mod.x + 0.5 + dx, mod.y + 0.5 + dy, mod.z + 1 - base)
    g.rotation.z = (mod.rot ?? 0) * Math.PI / 2
    return g
  }
}
