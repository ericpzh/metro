import { officeChair } from './OfficeChair.ts'
import * as THREE from 'three'
import { PieceBuilder, slab, plate, placeLocal } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { DESK_HEIGHT } from '../../../sim/constants.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry } from '../tierGeometry.ts'

function deskBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(tierBoxGeometry(sx, sy, sz), mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  parent.add(mesh)
  return mesh
}

/** Control-room workstation, with the chair tucked into its own cell (§5.7). */
export class DeskModel extends PieceBuilder {
  readonly kind = 'desk'
  build(mod: Extract<Module, { type: 'desk' }>): THREE.Group {
    if (mod.cfg.variant === 'screening') return this.buildScreeningDesk(mod)
    const g = new THREE.Group(), mats = this.ctx.mats
    const high = isHighDetail()
    const low = isLowDetail()
    deskBox(g, mats.white, 0, -0.18, 0.74, 0.98, 0.6, 0.045, 'desktop')
    if (high) slab(g, mats.darkSteel, 0, -0.18, 0.711, 0.96, 0.58, 0.012)
    // End panels and a modesty panel leave the knee space open on the chair side.
    for (const x of [-0.44, 0.44]) {
      deskBox(g, mats.white, x, -0.2, 0.36, 0.055, 0.52, 0.7, 'desk-end-panel')
      if (high) slab(g, mats.rubber, x, -0.2, 0.035, 0.07, 0.5, 0.04)
    }
    deskBox(g, mats.darkSteel, 0, -0.43, 0.43, 0.84, 0.025, 0.42, 'modesty-panel')
    if (!low) {
      slab(g, mats.white, -0.325, -0.22, 0.52, 0.16, 0.36, 0.37).name = 'drawer-pedestal'
      if (high) for (const z of [0.43, 0.58]) slab(g, mats.darkSteel, -0.325, -0.031, z, 0.07, 0.012, 0.012)
      slab(g, mats.darkSteel, 0, -0.425, 0.89, 0.84, 0.035, 0.24).name = 'cable-partition'
    }
    // Both widescreen monitors face the operator; ink sits outside each bezel.
    for (const x of [-0.225, 0.225]) {
      if (high) slab(g, mats.rubber, x, -0.24, 0.78, 0.2, 0.14, 0.025)
      deskBox(g, mats.darkSteel, x, -0.265, 0.88, 0.035, 0.035, 0.19, 'monitor-stem')
      deskBox(g, mats.rubber, x, -0.245, DESK_HEIGHT - 0.135, 0.42, 0.045, 0.27, 'monitor-housing')
      plate(g, mats.desktopScreen, 0.38, 0.225, x, -0.221, DESK_HEIGHT - 0.135, Math.PI).name = 'monitor-screen'
    }
    if (!low) {
      slab(g, mats.rubber, -0.07, 0.022, 0.775, 0.31, 0.115, 0.022).name = 'keyboard'
      if (high) {
        for (let row = 0; row < 3; row++) slab(g, mats.darkSteel, -0.07, -0.012 + row * 0.03, 0.788, 0.275, 0.009, 0.004)
        slab(g, mats.darkSteel, 0.22, 0.025, 0.766, 0.14, 0.15, 0.006).name = 'mouse-pad'
      }
      slab(g, mats.rubber, 0.22, 0.02, 0.782, 0.046, 0.067, 0.027).name = 'mouse'
      if (high) slab(g, mats.white, -0.34, 0.015, 0.766, 0.14, 0.16, 0.006).name = 'paperwork'
    }
    const chair = officeChair(mats)
    chair.position.y = 0.265
    g.add(chair)
    // Default approach is −y, matching other floor furniture and the rail preview.
    g.rotation.z = Math.PI
    const placed = new THREE.Group()
    placed.add(g)
    return placeLocal(placed, mod)
  }

  private buildScreeningDesk(mod: Extract<Module, { type: 'desk' }>): THREE.Group {
    const g = new THREE.Group(), mats = this.ctx.mats
    const high = isHighDetail()
    const low = isLowDetail()
    deskBox(g, mats.steel, 1, 0.15, 0.755, 2.94, 0.67, 0.05, 'screening-worktop')
    if (high) slab(g, mats.darkSteel, 1, 0.15, 0.712, 2.90, 0.62, 0.04)
    deskBox(g, mats.white, 1, 0.438, 0.412, 2.84, 0.05, 0.57, 'modesty-panel')
    for (const x of [-0.385, 2.385]) {
      deskBox(g, mats.white, x, 0.15, 0.37, 0.085, 0.60, 0.66, 'desk-end-panel')
      if (high) slab(g, mats.darkSteel, x, 0.15, 0.02, 0.10, 0.62, 0.04)
    }
    deskBox(g, mats.white, 2.10, 0.15, 0.365, 0.47, 0.57, 0.65, 'tray-cabinet')
    if (high) {
      for (const z of [0.22, 0.41, 0.60]) {
        slab(g, mats.darkSteel, 2.10, -0.139, z, 0.43, 0.01, 0.009)
        slab(g, mats.darkSteel, 2.10, -0.153, z + 0.045, 0.125, 0.025, 0.017)
      }
    }

    // Keep one end open for bags. Low rails define the shallow return tray.
    if (!low) {
      for (const x of [-0.30, 0.60]) {
        slab(g, mats.steel, x, 0.20, 0.804, 0.025, 0.50, 0.048)
      }
      slab(g, mats.steel, 0.15, 0.441, 0.804, 0.90, 0.025, 0.048)
      slab(g, mats.rubber, 1.34, 0.26, 0.796, 0.32, 0.21, 0.032)
    }
    deskBox(g, mats.darkSteel, 1.34, 0.29, 0.898, 0.06, 0.055, 0.18, 'monitor-stem')
    deskBox(g, mats.rubber, 1.34, 0.264, 1.05, 0.49, 0.054, 0.30, 'monitor-housing')
    plate(g, mats.desktopScreen, 0.44, 0.254, 1.34, 0.236, 1.05, 0).name = 'monitor-screen'
    if (!low) {
      slab(g, mats.rubber, 1.32, -0.02, 0.795, 0.34, 0.14, 0.03)
      if (high) slab(g, mats.rubber, 1.60, -0.01, 0.798, 0.05, 0.072, 0.036)
    }
    const chair = officeChair(mats)
    chair.position.set(1.34, -0.267, 0)
    chair.rotation.z = Math.PI
    g.add(chair)
    return placeLocal(g, mod)
  }
}

