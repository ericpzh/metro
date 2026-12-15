import * as THREE from 'three'
import { isBalancedDetail, isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, modelCeilingLocal } from '../PieceBuilder.ts'
import { VENT_WIDTH, VENT_DEPTH, ventCeilingZ, type VentModule } from '../../../sim/vents.ts'

function panelSlab(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(tierPanelGeometry(sx, sy, sz, 'z'), mat)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

/** A flush ceiling grille with a recessed dark duct and separated metal blades (§5.7). */
export class VentModel extends PieceBuilder {
  readonly kind = 'vent'
  build(mod: VentModule): THREE.Group {
    const g = new THREE.Group()
    // The line the grille hangs from: the **top block** over its own cell (`hangCeilingLocal`),
    // else the real slab overhead — and with no slab to read (a ghost in an empty station) the
    // nominal storey line stands in. The 5 m grid line floated a 基准高度-1 station's vents a
    // metre below their ceiling.
    const ceiling = modelCeilingLocal(this.ctx, mod, ventCeilingZ(mod) - mod.z - 1)
    const border = 0.045
    const opening = VENT_WIDTH - border * 2
    const edge = (VENT_WIDTH - border) / 2
    // Four frame bars meet at their edges. The duct backing sits above the
    // blades, so neither overlapping caps nor coplanar faces can flicker.
    const frameDepth = VENT_DEPTH - CEILING_MOUNT_CLEARANCE
    const frameZ = ceiling - CEILING_MOUNT_CLEARANCE - frameDepth / 2
    const backingDepth = 0.015 - CEILING_MOUNT_CLEARANCE
    const backingZ = ceiling - CEILING_MOUNT_CLEARANCE - backingDepth / 2
    for (const y of [-edge, edge]) panelSlab(g, this.ctx.mats.steel, 0, y, frameZ, VENT_WIDTH, border, frameDepth)
    for (const x of [-edge, edge]) panelSlab(g, this.ctx.mats.steel, x, 0, frameZ, border, opening, frameDepth)
    panelSlab(g, this.ctx.mats.black, 0, 0, backingZ, opening, opening, backingDepth)
    const balanced = isBalancedDetail()
    const low = isLowDetail()
    for (let i = 0; i < 9; i++) {
      if (low && i !== 1 && i !== 4 && i !== 7) continue
      if (balanced && i % 2 === 1) continue
      const y = -opening / 2 + (i + 0.5) * opening / 9
      panelSlab(g, this.ctx.mats.steel, 0, y, ceiling - 0.0425, opening, 0.026, 0.025)
    }
    return this.placeLocal(g, mod)
  }
}
