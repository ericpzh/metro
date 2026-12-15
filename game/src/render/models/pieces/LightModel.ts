import * as THREE from 'three'
import { isLowDetail, tierCylinderGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, modelCeilingLocal } from '../PieceBuilder.ts'
import { LIGHT_DEPTH, lightCeilingZ, lightOffset, lightSpec, type LightModule } from '../../../sim/lights.ts'

/** Flush ceiling housing and a downward-facing diffuser (§5.7). */
export class LightModel extends PieceBuilder {
  readonly kind = 'light'
  build(mod: LightModule): THREE.Group {
    const g = new THREE.Group()
    const diffuserMat = this.ctx.mats.lightDiffuser
    const { width, depth } = lightSpec(mod)
    const offset = lightOffset(mod)
    // The line the housing hangs from: the **top block** over its own cell (`hangCeilingLocal`),
    // else the real slab overhead — and with no slab to read (a ghost in an empty station) the
    // nominal storey line stands in. The 5 m grid line floated a 基准高度-1 station's lights a
    // metre below their ceiling.
    const ceiling = modelCeilingLocal(this.ctx, mod, lightCeilingZ(mod) - mod.z - 1)
    // The diffuser fills the bottom centimetre. A full-depth steel body would
    // put its bottom face on the luminous face, making the two surfaces flicker.
    // Inset the housing top slightly below `ceiling` so it never z-fights against
    // DoubleSide suspended-ceiling undersides when viewed from above.
    const diffuserDepth = 0.01
    const housingDepth = LIGHT_DEPTH - diffuserDepth - CEILING_MOUNT_CLEARANCE
    const housingZ = ceiling - CEILING_MOUNT_CLEARANCE - housingDepth / 2
    if (mod.cfg.variant === 'rectangular') {
      const housing = new THREE.Mesh(tierPanelGeometry(width, depth, housingDepth, 'z'), this.ctx.mats.steel)
      housing.position.set(offset.x, offset.y, housingZ)
      g.add(housing)
      const diffuser = new THREE.Mesh(tierPanelGeometry(width - 0.04, depth - 0.02, diffuserDepth, 'z', undefined, -1), diffuserMat)
      diffuser.position.set(offset.x, offset.y, ceiling - LIGHT_DEPTH + diffuserDepth / 2)
      g.add(diffuser)
    } else {
      const housing = new THREE.Mesh(
        tierCylinderGeometry(width / 2, width / 2, housingDepth, 32, 16, 6, true),
        this.ctx.mats.steel,
      )
      housing.rotation.x = Math.PI / 2
      housing.position.z = housingZ
      g.add(housing)
      const diffuserGeo = isLowDetail()
        ? new THREE.CircleGeometry(width / 2 - 0.02, 6).rotateX(Math.PI / 2).translate(0, -diffuserDepth / 2, 0)
        : new THREE.CylinderGeometry(width / 2 - 0.02, width / 2 - 0.02, diffuserDepth, tierSegments(32, 16, 6))
      const diffuser = new THREE.Mesh(diffuserGeo, diffuserMat)
      diffuser.rotation.x = Math.PI / 2
      diffuser.position.z = ceiling - LIGHT_DEPTH + diffuserDepth / 2
      g.add(diffuser)
    }
    return this.placeLocal(g, { ...mod, rot: 0 })
  }
}
