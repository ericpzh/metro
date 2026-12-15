import * as THREE from 'three'
import { isLowDetail, tierCylinderGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, modelCeilingLocal } from '../PieceBuilder.ts'
import { WALL_LIGHT_HEAD, isWallLight, LIGHT_DEPTH, lightCeilingZ, lightOffset, lightSpec, type LightModule } from '../../../sim/lights.ts'

/** Flush ceiling housing and a downward-facing diffuser (§5.7). */
export class LightModel extends PieceBuilder {
  readonly kind = 'light'
  build(mod: LightModule): THREE.Group {
    const g = new THREE.Group()
    const diffuserMat = this.ctx.mats.lightDiffuser
    if (isWallLight(mod.cfg)) {
      const { darkSteel, steel } = this.ctx.mats
      const head = new THREE.Group()
      g.add(head)
      const box = (parent: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), mat)
        mesh.position.set(x, y, z)
        parent.add(mesh)
      }
      const disc = (parent: THREE.Group, mat: THREE.Material, y: number, radius: number, depth: number) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, tierSegments(32, 16, 8)), mat)
        mesh.position.y = y
        parent.add(mesh)
      }
      const mount = new THREE.Group()
      mount.position.z = .5
      g.add(mount)
      const pose = WALL_LIGHT_HEAD[mod.cfg.variant === 'spot' ? 'spot' : 'wall']
      head.position.set(0, pose.inset, .5)
      head.rotation.x = -pose.pitch
      if (mod.cfg.variant === 'spot') {
        disc(mount, darkSteel, -.46, .155, .08)
        disc(mount, steel, -.418, .131, .006)
        disc(mount, darkSteel, -.412, .126, .008)
        for (const side of [-1, 1]) {
          box(mount, darkSteel, side * .101, -.328, .042, .018, .18, .045)
          box(mount, steel, side * .113, -.253, .042, .009, .027, .027)
        }
        disc(head, darkSteel, 0, .098, .27)
        disc(head, steel, .138, .094, .008)
        disc(head, diffuserMat, .144, .081, .006)
      } else {
        box(mount, darkSteel, 0, -.478, 0, .32, .044, .205)
        box(mount, darkSteel, 0, -.4445, .03, .295, .035, .135)
        box(head, darkSteel, 0, 0, 0, .31, .048, .175)
        box(head, steel, 0, .0265, 0, .287, .006, .1505)
        box(head, diffuserMat, 0, .0345, 0, .2735, .011, .138)
        if (!isLowDetail()) for (let i = -8; i <= 8; i++)
          box(head, steel, i * .015, .0405, 0, .001, .0015, .134)
      }
      return this.placeLocal(g, mod)
    }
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
