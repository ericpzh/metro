import * as THREE from 'three'
import { CABIN_FLOOR_Z } from '../../../sim/stock.ts'
import type { ModelDetail } from '../../detailPolicy.ts'
import { atLeastBalanced, currentModelDetail, isHighDetail, tierSegments } from '../tierGeometry.ts'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { dSection } from './DTrainShell.ts'
import { cutCabinGangway, buildCabinGangwayFrame, CABIN_END_DEPTH } from './TrainCabinRefit.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'

/** The passage surround fits the D cross-section at coupled ends. */
export function buildDCabinEnd(g: THREE.Group, mats: ModelMaterials, refit: TrainCabinRefit,
  end: number, outward: number): void {
  const wall = (steps: number, curveSegments: number) => {
    const section = new THREE.Shape(Array.from({ length: steps }, (_, i) => {
      const edge = dSection(i / steps)
      return new THREE.Vector2(.985 * edge.x, edge.y)
    }))
    section.closePath()
    cutCabinGangway(section)
    const surface = new THREE.ExtrudeGeometry(section, { depth: CABIN_END_DEPTH, bevelEnabled: false, curveSegments })
    surface.rotateY(Math.PI / 2)
    surface.rotateX(Math.PI / 2)
    return surface
  }
  const bulkhead = new THREE.Mesh(wall(tierSegments(64, 32, 16), tierSegments(4, 2, 1)), refit.lining)
  bulkhead.name = 'car-end-bulkhead'
  bulkhead.position.x = end - (outward > 0 ? CABIN_END_DEPTH : 0)
  g.add(bulkhead)
  buildCabinGangwayFrame(g, mats, end, outward)
}

function seatShell(detail: ModelDetail): THREE.BufferGeometry {
  if (detail === 'low') {
    return new THREE.BoxGeometry(0.606, 0.470, 0.651).translate(-0.036, 0, 0.7465)
  }
  // Travel is +x and the 2D section is a single moulded pan and backrest.
  const shape = new THREE.Shape()
  shape.moveTo(.23, .438)
  shape.quadraticCurveTo(.03, .423, -.14, .443)
  shape.quadraticCurveTo(-.235, .451, -.254, .566)
  shape.lineTo(-.327, 1.027)
  shape.quadraticCurveTo(-.329, 1.052, -.301, 1.06)
  shape.lineTo(-.277, 1.06)
  shape.quadraticCurveTo(-.256, 1.057, -.25, 1.027)
  shape.lineTo(-.182, .572)
  shape.quadraticCurveTo(-.166, .501, -.114, .496)
  shape.quadraticCurveTo(.06, .463, .231, .483)
  shape.quadraticCurveTo(.254, .479, .255, .458)
  shape.closePath()
  const high = detail === 'high'
  const result = new THREE.ExtrudeGeometry(shape, {
    depth: .446, bevelEnabled: high, bevelSize: .012, bevelThickness: .012, bevelSegments: 2, curveSegments: high ? 5 : 3,
  })
  result.translate(0, 0, -.223)
  result.rotateX(Math.PI / 2)
  return result
}

function seatRail(g: THREE.Group, material: THREE.Material, name: string, points: THREE.Vector3[], radius: number): void {
  if (!isHighDetail()) return
  const curve = new THREE.CatmullRomCurve3(points)
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, radius, 14, false), material)
  mesh.name = name
  g.add(mesh)
}

export function buildDTransverseBay(g: THREE.Group, mats: ModelMaterials, refit: TrainCabinRefit,
  a: number, b: number, side: number): void {
  const detail = currentModelDetail()
  const span = b - a
  const rows = span >= 2.85 ? 4 : span >= 2 ? 2 : 1
  const geometry = seatShell(detail)
  for (let row = 0; row < rows; row++) {
    const facing = row < rows / 2 ? 1 : -1
    const inset = .39 + (facing > 0 ? row : rows - row - 1) * .63
    const centre = rows === 1 ? (a + b) / 2 : facing > 0 ? a + inset : b - inset
    const point = (x: number, y: number, z: number) => new THREE.Vector3(centre + x * facing, side * y, CABIN_FLOOR_Z + z)
    slab(g, mats.trainDark, centre, side * .913, CABIN_FLOOR_Z + .389, .414, 1.013, .075).name = 'd-seat-pair-base'
    if (atLeastBalanced(detail)) {
      slab(g, mats.trainDark, centre, side * .69, CABIN_FLOOR_Z + .19, .12, .09, .38).name = 'd-seat-pedestal'
    }
    if (isHighDetail(detail)) {
      slab(g, refit.accent, centre, side * .642, CABIN_FLOOR_Z + .195, .038, .012, .368).name = 'd-seat-pedestal-trim'
    }
    for (const y of [.66, 1.17]) {
      const seat = new THREE.Mesh(geometry.clone(), refit.expressSeat ?? refit.brushed)
      seat.position.copy(point(0, y, 0))
      seat.rotation.z = facing > 0 ? 0 : Math.PI
      seat.name = 'd-transverse-seat'
      g.add(seat)
    }
    seatRail(g, refit.brushed, 'd-seatback-grab-handle', [point(-.29, .52, 1.045), point(-.303, .55, 1.135),
      point(-.302, .74, 1.14), point(-.288, .79, 1.045)], .016)
    seatRail(g, refit.accent, 'd-seat-armrest-trim', [point(-.177, .424, .53), point(-.09, .424, .64),
      point(.117, .424, .632), point(.222, .424, .474)], .018)
  }
  geometry.dispose()
}
