// Stainless two-stream station bin (垃圾桶, GAME-SPEC §5.7).

import * as THREE from 'three'
import { isHighDetail, isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import { PieceBuilder, slab, plate, placeLocalAtEdge } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'

/* ------------------------------------------- litter bin and extinguisher box */

function panelSlab(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  axis: 'x' | 'y' | 'z',
  sign?: -1 | 1,
): THREE.Mesh {
  const mesh = new THREE.Mesh(tierPanelGeometry(sx, sy, sz, axis, undefined, sign), mat)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

/**
 * Litter bin (垃圾桶, 装饰): the reference stainless double bin — 0.88 × 0.42 m in
 * plan and 0.95 m tall, the drawn height `FLAT_HEIGHT.bin` reserves.
 *
 * The enclosed cabinet carries two white sorting stickers under a sloping crown.
 * Each mouth is an actual four-sided hopper with a dark well below it, so the
 * opening keeps its depth from above and from the approach face (local −y).
 */
function buildBin(mats: ModelMaterials): THREE.Group {
  const g = new THREE.Group()
  const steel = mats.binSteel
  const w = 0.88
  const d = 0.42
  const high = isHighDetail()
  const low = isLowDetail()
  // A recessed toe and projecting folded sill, as on the photographed cabinet.
  if (high) slab(g, mats.darkSteel, 0, 0, 0.025, 0.79, 0.34, 0.05)
  panelSlab(g, steel, 0, 0, 0.065, w, d, 0.03, 'z', 1)
  if (high) slab(g, steel, 0, 0, 0.09, 0.84, 0.39, 0.02)
  // Back wall runs full height up to the underside of the top back lip (z = 0.916).
  panelSlab(g, steel, 0, 0.187, 0.508, 0.84, 0.026, 0.816, 'y', 1)
  for (const x of [-0.407, 0.407]) panelSlab(g, steel, x, -0.013, 0.45, 0.026, 0.374, 0.7, 'x', x < 0 ? -1 : 1)
  panelSlab(g, steel, 0, -0.187, 0.45, 0.79, 0.026, 0.7, 'y', -1)
  // A folded perimeter around the removable front, with the print clear of it.
  if (high) {
    for (const x of [-0.39, 0.39]) slab(g, mats.darkSteel, x, -0.201, 0.448, 0.002, 0.002, 0.674)
    slab(g, mats.darkSteel, 0, -0.201, 0.113, 0.78, 0.002, 0.002)
  }
  plate(g, mats.binLabels, 0.76, 0.57, 0, -0.204, 0.49, 0)
  if (!low) {
    slab(g, steel, 0, -0.193, 0.818, w, 0.034, 0.036)
    slab(g, steel, 0, 0.18, 0.933, w, 0.06, 0.034)
  }

  type Point = [number, number, number]
  // Individually wound faces give the hoppers inward normals and the folded
  // crown outward normals without making a transparent, double-sided shell.
  const face = (a: Point, b: Point, c: Point, e: Point, inward = false) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...e], 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    geo.setIndex(inward ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3])
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, steel); g.add(mesh)
    return mesh
  }
  // Sloped side caps and centre bridge frame two open trapezoidal mouths.
  for (const [left, right] of [[-0.44, -0.395], [-0.022, 0.022], [0.395, 0.44]]) {
    face([left, -0.176, 0.836], [right, -0.176, 0.836], [right, 0.15, 0.95], [left, 0.15, 0.95])
  }
  // Upper cabinet side trapezoids close the sloped sides flush at x = ±0.42 up to the lip underside.
  face([-0.42, -0.176, 0.8], [-0.42, 0.15, 0.916], [-0.42, 0.174, 0.916], [-0.42, 0.174, 0.8])
  face([0.42, 0.174, 0.8], [0.42, 0.174, 0.916], [0.42, 0.15, 0.916], [0.42, -0.176, 0.8])
  // Sloped outer rim bands and underside returns connect the front and back overhanging lips.
  if (high) {
    face([-0.44, -0.176, 0.8], [-0.44, -0.176, 0.836], [-0.44, 0.15, 0.95], [-0.44, 0.15, 0.916])
    face([0.44, 0.15, 0.916], [0.44, 0.15, 0.95], [0.44, -0.176, 0.836], [0.44, -0.176, 0.8])
    face([-0.44, -0.176, 0.8], [-0.44, 0.15, 0.916], [-0.42, 0.15, 0.916], [-0.42, -0.176, 0.8])
    face([0.42, -0.176, 0.8], [0.42, 0.15, 0.916], [0.44, 0.15, 0.916], [0.44, -0.176, 0.8])
  }
  for (const x of [-0.2085, 0.2085]) {
    if (!low) {
      const l = x - 0.1865, r = x + 0.1865
      const bl = x - 0.125, br = x + 0.125
      face([l, -0.176, 0.836], [bl, -0.09, 0.755], [br, -0.09, 0.755], [r, -0.176, 0.836], true)
      face([r, 0.15, 0.95], [br, 0.08, 0.755], [bl, 0.08, 0.755], [l, 0.15, 0.95], true)
      face([l, 0.15, 0.95], [bl, 0.08, 0.755], [bl, -0.09, 0.755], [l, -0.176, 0.836], true)
      face([r, -0.176, 0.836], [br, -0.09, 0.755], [br, 0.08, 0.755], [r, 0.15, 0.95], true)
    }
    panelSlab(g, mats.black, x, -0.005, 0.732, 0.25, 0.17, 0.012, 'z', 1)
  }
  return g
}

export class BinModel extends PieceBuilder {
  readonly kind = 'bin'
  build(mod: Extract<Module, { type: 'bin' }>): THREE.Group {
    return placeLocalAtEdge(buildBin(this.ctx.mats), mod, 0.436, this.ctx.data?.modules)
  }
}

