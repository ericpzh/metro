import { cityStyleFor } from '../../../sim/cityStyles.ts'
import * as THREE from 'three'
import { PieceBuilder, applyWallFace, plate } from '../PieceBuilder.ts'
import { exitSpan } from '../../../sim/exits.ts'
import { bindExitHeaderMap } from './ExitModel.ts'
import { exitHeaderScale } from '../../exitHeaderResolution.ts'
import { tierPanelGeometry } from '../tierGeometry.ts'
import type { Module } from '../../../sim/types.ts'
export class DoorwayExitModel extends PieceBuilder {
  readonly kind = 'exit'
  build(mod: Extract<Module, { type: 'exit' }>): THREE.Group {
    const g = new THREE.Group()
    g.userData.exitHeaderScale=exitHeaderScale(this.ctx.data.cityStyle)
    const { centre, half } = exitSpan(mod)
    const width = half * 2
    // 地面 X向 is a wall-fixed exit panel: the anchor's −y face sits flush
    // against a one-metre block. The old floor feet made it read as a totem.
    const backing = new THREE.Mesh(tierPanelGeometry(width, 0.05, 0.78, 'y', this.detail), this.ctx.mats.darkSteel)
    backing.position.set(centre, -0.475, 0.5)
    g.add(backing)
    const panel = this.ownedMaterial(new THREE.MeshStandardMaterial({ color: cityStyleFor(this.ctx.data.cityStyle).entranceColour }))
    bindArtwork(g, data => panel.color.set(cityStyleFor(data.cityStyle).entranceColour))
    const trim = new THREE.Mesh(tierPanelGeometry(width - 0.06, 0.02, 0.68, 'y', this.detail), panel)
    trim.position.set(centre, -0.441, 0.5)
    g.add(trim)
    const map = bindExitHeaderMap(g, this.ctx, mod, width - .12, .48)
    const mat = this.ownedMaterial(new THREE.MeshBasicMaterial({ map }))
    plate(g, mat, width - 0.12, 0.48, centre, -0.428, 0.5, Math.PI).name='exit-doorway-sign'
    if (!applyWallFace(g, mod, centre)) this.placeLocal(g, mod)
    // The logical exit remains on the floor storey; only the sign follows the
    // exact backing block course the player clicked.
    g.position.z += (mod.cfg.mountZ ?? mod.z + 1) - (mod.z + 1)
    return g
  }
}
import { bindArtwork } from '../../artwork.ts'
