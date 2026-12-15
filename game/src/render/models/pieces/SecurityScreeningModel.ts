import * as THREE from 'three'
import type { Module } from '../../../sim/types.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry } from '../tierGeometry.ts'
import { PieceBuilder, placeLocal, slab } from '../PieceBuilder.ts'

function screeningBox(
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

/** A two-ended baggage conveyor with a curtained tunnel and raised guide rails. */
export class XrayScannerModel extends PieceBuilder {
  readonly kind = 'xray-scanner'

  build(mod: Module): THREE.Group {
    const group = new THREE.Group(), mats = this.ctx.mats
    const high = isHighDetail()
    const low = isLowDetail()
    const part = (name: string, mat: THREE.Material, x: number, y: number, z: number,
      width: number, depth: number, height: number) =>
      screeningBox(group, mat, x + 1, y, z, width, depth, height, name)
    part('scanner-plinth', mats.darkSteel, 0, 0, 0.055, 1.12, 0.80, 0.11)
    part('scanner-cabinet', mats.white, 0, 0, 0.397, 1.16, 0.86, 0.602)
    part('conveyor-belt', mats.rubber, 0, 0, 0.715, 2.94, 0.69, 0.04)
    part('scanner-hood', mats.white, 0, 0, 1.5275, 1.16, 0.90, 0.185)
    for (const side of [-1, 1]) {
      part('tunnel-jamb', mats.white, 0, side * 0.397, 1.074, 1.16, 0.106, 0.745)
      part('conveyor-rail', mats.steel, 0, side * 0.374, 0.737, 2.94, 0.049, 0.083)
      const x = side * 0.56
      part('conveyor-curtain', mats.rubber, x, 0, 1.084, 0.045, 0.682, 0.692)
      if (low) continue
      for (const lx of [-1.28, 1.28]) {
        part('conveyor-leg', mats.darkSteel, lx, side * 0.324, 0.352, 0.055, 0.055, 0.704)
        part('conveyor-foot', mats.rubber, lx, side * 0.324, 0.022, 0.10, 0.10, 0.044)
      }
      part('scanner-lintel-trim', mats.darkSteel, side * 0.583, 0, 1.473, 0.024, 0.88, 0.075)
      part('scanner-ready-light', mats.green, side * 0.592, -0.28, 1.475, 0.015, 0.045, 0.028)
      part('scanner-warning-light', mats.orange, side * 0.592, -0.215, 1.475, 0.015, 0.036, 0.028)
      if (high) {
        for (let i = 0; i < 10; i++) {
          part('curtain-strip', i % 2 ? mats.black : mats.rubber,
            side * 0.587, (i - 4.5) * 0.067, 1.078, 0.022, 0.063, 0.675 + (i % 3) * 0.013)
        }
      }
      for (let i = 0; i < 6; i++) {
        if (!high && i % 2 === 1) continue
        part('conveyor-roller', mats.steel, side * (0.65 + i * 0.151), 0, 0.735,
          0.042, 0.671, 0.022)
      }
      part('service-panel', mats.darkSteel, 0, side * 0.431, 0.372, 0.83, 0.012, 0.36)
      if (high) {
        for (let i = 0; i < 6; i++) {
          part('service-panel-vent', mats.black, 0.19, side * 0.439, 0.312 + i * 0.027, 0.30, 0.006, 0.010)
        }
      }
    }
    return placeLocal(group, mod)
  }
}

/** Bright 3D walk-through arrow (`local -y → +y`) for placement previews and selection overlays. */
export function buildMetalDetectorDirectionArrow(mat: THREE.Material): THREE.Group {
  const arrow = new THREE.Group()
  arrow.name = 'preview-direction-arrow'
  const shaft = slab(arrow, mat, 0, -0.20, 0.22, 0.16, 0.52, 0.08)
  shaft.name = 'preview-direction-arrow'
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.40, 4), mat)
  head.name = 'preview-direction-arrow'
  head.position.set(0, 0.26, 0.22)
  arrow.add(head)
  return arrow
}

/** Walk-through arch with an unobstructed opening and fascia indicators. */
export class MetalDetectorModel extends PieceBuilder {
  readonly kind = 'metal-detector'

  build(mod: Module): THREE.Group {
    const group = new THREE.Group(), mats = this.ctx.mats
    const high = isHighDetail()
    const low = isLowDetail()
    for (const side of [-1, 1]) {
      screeningBox(group, mats.darkSteel, side * 0.4275, 0, 0.033, 0.125, 0.48, 0.066, 'detector-foot')
      screeningBox(group, mats.white, side * 0.425, 0, 1.10, 0.11, 0.416, 2.11, 'detector-upright')
      if (!low) {
        for (const face of [-1, 1]) {
          slab(group, mats.darkSteel, side * 0.427, face * 0.211, 1.10, 0.089, 0.021, 2.08)
          if (high) {
            for (let i = 0; i < 5; i++) {
              slab(group, mats.gateNavy, side * 0.428, face * 0.224, 0.34 + i * 0.35, 0.032, 0.008, 0.16)
            }
          }
        }
      }
    }
    screeningBox(group, mats.white, 0, 0, 2.235, 0.96, 0.42, 0.17, 'detector-header')
    for (const face of [-1, 1]) {
      if (!low) slab(group, mats.darkSteel, 0, face * 0.217, 2.232, 0.80, 0.028, 0.142)
      screeningBox(group, mats.gateNavy, -face * 0.056, face * 0.234, 2.234, 0.48, 0.012, 0.098, 'detector-display')
      if (!low) {
        slab(group, mats.blue, -face * 0.151, face * 0.241, 2.235, 0.24, 0.005, 0.063)
        if (high) {
          for (const height of [2.215, 2.235, 2.255]) {
            slab(group, mats.white, -face * 0.151, face * 0.245, height, 0.183, 0.004, 0.005)
          }
        }
        slab(group, mats.green, face * 0.255, face * 0.235, 2.235, 0.038, 0.012, 0.026)
        slab(group, mats.orange, face * 0.316, face * 0.235, 2.235, 0.023, 0.012, 0.026)
      }
    }
    if (this.ctx.preview) {
      const arrow = buildMetalDetectorDirectionArrow(mats.ledGreen)
      arrow.traverse(part => {
        if ((part as THREE.Mesh).isMesh) {
          part.userData.previewOpacity = 0.90
          part.userData.previewTint = 0x48e08a
          part.userData.previewBlockedTint = 0xff4b42
        }
      })
      group.add(arrow)
    }
    return placeLocal(group, mod)
  }
}
