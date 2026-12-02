import { officeChair } from './OfficeChair.ts'
import * as THREE from 'three'
import { PieceBuilder, slab, plate, placeLocal } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { DESK_HEIGHT } from '../../../sim/constants.ts'
import { omitModelDetail, panelModelDetail } from '../../modelDetail.ts'

/** Control-room workstation, with the chair tucked into its own cell (§5.7). */
export class DeskModel extends PieceBuilder {
  readonly kind = 'desk'
  build(mod: Extract<Module, { type: 'desk' }>): THREE.Group {
    if (mod.cfg.variant === 'screening') return this.buildScreeningDesk(mod)
    const g = new THREE.Group(), mats = this.ctx.mats
    slab(g, mats.white, 0, -0.18, 0.74, 0.98, 0.6, 0.045).name = 'desktop'
    slab(g, mats.darkSteel, 0, -0.18, 0.711, 0.96, 0.58, 0.012)
    // End panels and a modesty panel leave the knee space open on the chair side.
    for (const x of [-0.44, 0.44]) {
      slab(g, mats.white, x, -0.2, 0.36, 0.055, 0.52, 0.7).name = 'desk-end-panel'
      slab(g, mats.rubber, x, -0.2, 0.035, 0.07, 0.5, 0.04)
    }
    slab(g, mats.darkSteel, 0, -0.43, 0.43, 0.84, 0.025, 0.42).name = 'modesty-panel'
    slab(g, mats.white, -0.325, -0.22, 0.52, 0.16, 0.36, 0.37).name = 'drawer-pedestal'
    for (const z of [0.43, 0.58]) slab(g, mats.darkSteel, -0.325, -0.031, z, 0.07, 0.012, 0.012)
    slab(g, mats.darkSteel, 0, -0.425, 0.89, 0.84, 0.035, 0.24).name = 'cable-partition'
    // Both widescreen monitors face the operator; ink sits outside each bezel.
    for (const x of [-0.225, 0.225]) {
      slab(g, mats.rubber, x, -0.24, 0.78, 0.2, 0.14, 0.025)
      slab(g, mats.darkSteel, x, -0.265, 0.88, 0.035, 0.035, 0.19).name = 'monitor-stem'
      slab(g, mats.rubber, x, -0.245, DESK_HEIGHT - 0.135, 0.42, 0.045, 0.27).name = 'monitor-housing'
      plate(g, mats.desktopScreen, 0.38, 0.225, x, -0.221, DESK_HEIGHT - 0.135, Math.PI).name = 'monitor-screen'
    }
    slab(g, mats.rubber, -0.07, 0.022, 0.775, 0.31, 0.115, 0.022).name = 'keyboard'
    for (let row = 0; row < 3; row++) slab(g, mats.darkSteel, -0.07, -0.012 + row * 0.03, 0.788, 0.275, 0.009, 0.004)
    slab(g, mats.darkSteel, 0.22, 0.025, 0.766, 0.14, 0.15, 0.006).name = 'mouse-pad'
    slab(g, mats.rubber, 0.22, 0.02, 0.782, 0.046, 0.067, 0.027).name = 'mouse'
    slab(g, mats.white, -0.34, 0.015, 0.766, 0.14, 0.16, 0.006).name = 'paperwork'
    const chair = officeChair(mats)
    chair.position.y = 0.265
    g.add(chair)
    const keep = new Set(['desktop', 'desk-end-panel', 'modesty-panel', 'monitor-housing', 'monitor-screen', 'monitor-stem', 'chair-column', 'chair-seat'])
    for (const mesh of g.children as THREE.Mesh[]) {
      if (!mesh.isMesh) continue
      if (!keep.has(mesh.name)) omitModelDetail(mesh)
      else if (mesh.name === 'keyboard') panelModelDetail(mesh, 'z')
    }
    // Default approach is −y, matching other floor furniture and the rail preview.
    g.rotation.z = Math.PI
    const placed = new THREE.Group()
    placed.add(g)
    return placeLocal(placed, mod)
  }

  private buildScreeningDesk(mod: Extract<Module, { type: 'desk' }>): THREE.Group {
    const g = new THREE.Group(), mats = this.ctx.mats
    slab(g, mats.steel, 1, 0.15, 0.755, 2.94, 0.67, 0.05).name = 'screening-worktop'
    omitModelDetail(slab(g, mats.darkSteel, 1, 0.15, 0.712, 2.90, 0.62, 0.04))
    slab(g, mats.white, 1, 0.438, 0.412, 2.84, 0.05, 0.57).name = 'modesty-panel'
    for (const x of [-0.385, 2.385]) {
      slab(g, mats.white, x, 0.15, 0.37, 0.085, 0.60, 0.66).name = 'desk-end-panel'
      omitModelDetail(slab(g, mats.darkSteel, x, 0.15, 0.02, 0.10, 0.62, 0.04))
    }
    slab(g, mats.white, 2.10, 0.15, 0.365, 0.47, 0.57, 0.65).name = 'tray-cabinet'
    for (const z of [0.22, 0.41, 0.60]) {
      omitModelDetail(slab(g, mats.darkSteel, 2.10, -0.139, z, 0.43, 0.01, 0.009))
      omitModelDetail(slab(g, mats.darkSteel, 2.10, -0.153, z + 0.045, 0.125, 0.025, 0.017))
    }

    // Keep one end open for bags. Low rails define the shallow return tray.
    for (const x of [-0.30, 0.60]) {
      omitModelDetail(slab(g, mats.steel, x, 0.20, 0.804, 0.025, 0.50, 0.048))
    }
    omitModelDetail(slab(g, mats.steel, 0.15, 0.441, 0.804, 0.90, 0.025, 0.048))
    omitModelDetail(slab(g, mats.rubber, 1.34, 0.26, 0.796, 0.32, 0.21, 0.032))
    slab(g, mats.darkSteel, 1.34, 0.29, 0.898, 0.06, 0.055, 0.18).name = 'monitor-stem'
    slab(g, mats.rubber, 1.34, 0.264, 1.05, 0.49, 0.054, 0.30).name = 'monitor-housing'
    plate(g, mats.desktopScreen, 0.44, 0.254, 1.34, 0.236, 1.05, 0).name = 'monitor-screen'
    omitModelDetail(slab(g, mats.rubber, 1.32, -0.02, 0.795, 0.34, 0.14, 0.03))
    omitModelDetail(slab(g, mats.rubber, 1.60, -0.01, 0.798, 0.05, 0.072, 0.036))
    const chair = officeChair(mats)
    chair.position.set(1.34, -0.267, 0)
    chair.rotation.z = Math.PI
    g.add(chair)
    return placeLocal(g, mod)
  }
}

