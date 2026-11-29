import * as THREE from 'three'
import { CABIN_FLOOR_Z, CABIN_CEILING_Z } from '../../../sim/stock.ts'
import { setModelDetail } from '../../modelDetail.ts'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { dSection } from './DTrainShell.ts'
import { cutCabinGangway, buildCabinGangwayFrame, CABIN_END_DEPTH } from './TrainCabinRefit.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'

/** Both the passage surround and the driver's solid partition use the real D cross-section. */
export function buildDCabinEnd(g: THREE.Group, mats: ModelMaterials, refit: TrainCabinRefit,
  end: number, outward: number, driver: boolean): void {
  const section = new THREE.Shape(Array.from({ length: 64 }, (_, i) => {
    const edge = dSection(i / 64)
    return new THREE.Vector2(.985 * edge.x, edge.y)
  }))
  section.closePath()
  if (!driver) cutCabinGangway(section)
  const surface = new THREE.ExtrudeGeometry(section, { depth: CABIN_END_DEPTH, bevelEnabled: false, curveSegments: 4 })
  surface.rotateY(Math.PI / 2)
  surface.rotateX(Math.PI / 2)
  const driverFinish = refit.expressSeat ?? refit.brushed
  const bulkhead = new THREE.Mesh(surface, driver ? driverFinish : refit.lining)
  bulkhead.name = driver ? 'd-driver-cab-partition' : 'car-end-bulkhead'
  bulkhead.position.x = driver ? end - (outward < 0 ? CABIN_END_DEPTH : 0) : end - (outward > 0 ? CABIN_END_DEPTH : 0)
  g.add(bulkhead)
  if (!driver) {
    buildCabinGangwayFrame(g, mats, end, outward)
    return
  }

  // The crew door is a closed panel set into the solid bulkhead. Its hardware
  // and recessed seams face passengers at both ends of the consist.
  const height = CABIN_CEILING_Z - CABIN_FLOOR_Z - .14
  const centreZ = CABIN_FLOOR_Z + height / 2
  const face = end - outward * .012
  slab(g, mats.trainDark, face, 0, centreZ, .017, .78, height).name = 'd-driver-cab-door-seal'
  slab(g, driverFinish, face - outward * .012, 0, centreZ, .011, .755, height - .023).name = 'd-driver-cab-door'
  slab(g, refit.brushed, face - outward * .024, .283, 1.59, .018, .047, .153).name = 'd-driver-cab-door-pull'
  slab(g, mats.trainDark, face - outward * .035, .283, 1.59, .005, .021, .102).name = 'd-driver-cab-door-pull-recess'
  for (const side of [-1, 1]) {
    slab(g, refit.brushed, face, side * .876, CABIN_FLOOR_Z + .071, .017, .96, .14).name = 'd-driver-cab-kickplate'
    slab(g, mats.trainDark, face - outward * .012, side * .89, 2.06, .025, .427, .264).name = 'd-driver-cab-monitor-bezel'
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(.396, .232), refit.tv)
    screen.rotation.set(Math.PI / 2, 0, -outward * Math.PI / 2, 'ZYX')
    screen.position.set(face - outward * .026, side * .89, 2.06)
    screen.name = 'd-driver-cab-monitor-screen'
    g.add(screen)
  }
}

function seatShell(low = false): THREE.BufferGeometry {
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
  const result = new THREE.ExtrudeGeometry(shape, {
    depth: .446, bevelEnabled: !low, bevelSize: .012, bevelThickness: .012, bevelSegments: 2, curveSegments: low ? 2 : 5,
  })
  result.translate(0, 0, -.223)
  result.rotateX(Math.PI / 2)
  return result
}

function seatRail(g: THREE.Group, material: THREE.Material, name: string, points: THREE.Vector3[], radius: number): void {
  const curve = new THREE.CatmullRomCurve3(points)
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, radius, 6, false), material)
  mesh.name = name
  setModelDetail(mesh, new THREE.TubeGeometry(curve, 4, radius, 3, false))
  g.add(mesh)
}

export function buildDTransverseBay(g: THREE.Group, mats: ModelMaterials, refit: TrainCabinRefit,
  a: number, b: number, side: number): void {
  const span = b - a
  const rows = span >= 2.85 ? 4 : span >= 2 ? 2 : 1
  const geometry = seatShell()
  const lowGeometry = seatShell(true)
  for (let row = 0; row < rows; row++) {
    const facing = row < rows / 2 ? 1 : -1
    const inset = .39 + (facing > 0 ? row : rows - row - 1) * .63
    const centre = rows === 1 ? (a + b) / 2 : facing > 0 ? a + inset : b - inset
    const point = (x: number, y: number, z: number) => new THREE.Vector3(centre + x * facing, side * y, CABIN_FLOOR_Z + z)
    slab(g, mats.trainDark, centre, side * .913, CABIN_FLOOR_Z + .389, .414, 1.013, .075).name = 'd-seat-pair-base'
    slab(g, mats.trainDark, centre, side * .69, CABIN_FLOOR_Z + .19, .12, .09, .38).name = 'd-seat-pedestal'
    slab(g, refit.accent, centre, side * .642, CABIN_FLOOR_Z + .195, .038, .012, .368).name = 'd-seat-pedestal-trim'
    for (const y of [.66, 1.17]) {
      const seat = new THREE.Mesh(geometry.clone(), refit.expressSeat ?? refit.brushed)
      seat.position.copy(point(0, y, 0))
      seat.rotation.z = facing > 0 ? 0 : Math.PI
      seat.name = 'd-transverse-seat'
      // The moulded back and pan keep their concave outline at Low.
      setModelDetail(seat, lowGeometry.clone())
      g.add(seat)
    }
    seatRail(g, refit.brushed, 'd-seatback-grab-handle', [point(-.29, .52, 1.045), point(-.303, .55, 1.135),
      point(-.302, .74, 1.14), point(-.288, .79, 1.045)], .016)
    seatRail(g, refit.accent, 'd-seat-armrest-trim', [point(-.177, .424, .53), point(-.09, .424, .64),
      point(.117, .424, .632), point(.222, .424, .474)], .018)
  }
  geometry.dispose()
  lowGeometry.dispose()
}
