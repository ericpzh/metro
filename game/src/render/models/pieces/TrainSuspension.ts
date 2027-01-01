import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { slab } from '../PieceBuilder.ts'
import { isHighDetail, tierSegments } from '../tierGeometry.ts'

/**
 * Secondary suspension load path for the bolsterless 1,435 mm metro bogie:
 * twin large ribbed air springs seated on the dropped centre bolster pockets,
 * carbody load pads tucked inside the narrowest (Type C) flat underfloor,
 * central traction-rod pivot, and twin outboard secondary vertical dampers.
 */
export function buildTrainSuspension(g: THREE.Group, mats: ModelMaterials, centre: number, _axleZ: number, _axleHalfSpan: number): void {
  const bar = (name: string, material: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number) => {
    const part = slab(g, material, centre + x, y, z, w, d, h)
    part.name = `bogie-${name}`
    return part
  }

  // Secondary air springs centred at |Y| = 0.80 m (outer load pad 0.94 m < Type C's 0.9605 m flat underfloor).
  const airY = 0.80
  for (const side of [-1, 1]) {
    bar('air-cushion-seat', mats.darkSteel, 0, side * airY, 0.06, 0.48, 0.44, 0.045)
    const airGeometry = isHighDetail()
      ? new THREE.LatheGeometry(
        [
          [0, 0.08], [0.16, 0.08], [0.215, 0.115], [0.225, 0.165],
          [0.210, 0.215], [0.225, 0.265], [0.215, 0.315], [0.165, 0.355], [0, 0.355],
        ].map(([r, z]) => new THREE.Vector2(r, z)), 24)
      : new THREE.CylinderGeometry(0.22, 0.22, 0.275, tierSegments(24, 12, 6)).translate(0, 0.2175, 0)
    const air = new THREE.Mesh(airGeometry, mats.rubber)
    air.rotation.x = Math.PI / 2
    air.position.set(centre, side * airY, 0)
    air.name = 'bogie-secondary-air-cushion'
    g.add(air)
    bar('body-load-pad', mats.darkSteel, 0, side * airY, 0.402, 0.50, 0.30, 0.095)
  }

  // Centre pivot pin & carbody bolster cross-beam linking secondary air springs to the underframe.
  bar('upper-bolster', mats.darkSteel, 0, 0, 0.405, 0.42, 1.82, 0.09)
  bar('traction-centre-pin', mats.darkSteel, 0, 0, 0.16, 0.20, 0.20, 0.46)
}
