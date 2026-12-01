import { carShellAt } from './CarShellProfile.ts'
import { dHalfWidth } from './DTrainShell.ts'
import * as THREE from 'three'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { boxModelDetail, omitModelDetail, panelModelDetail, setModelDetail } from '../../modelDetail.ts'
import { trainStrapLow } from './TrainStrapLow.ts'
import { trainCabinRefitFor } from './TrainCabinRefit.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'
import { buildDTransverseBay } from './DTrainInterior.ts'
import { CABIN_FLOOR_Z, CABIN_HALF_W, CABIN_CEILING_Z, DOOR_HEAD_Z } from '../../../sim/stock.ts'

/** Continuous cabin lining follows the existing curved exterior envelope. */
export function trainCeilingHalfWidth(shellWidth: number, express = false): number {
  const roofHalfWidth = express ? dHalfWidth(CABIN_CEILING_Z) : Math.min(carShellAt(shellWidth, CABIN_CEILING_Z).y, carShellAt(shellWidth, CABIN_CEILING_Z, true).y)
  return roofHalfWidth - .02
}

export function buildTrainCeiling(g: THREE.Group, material: THREE.Material, start: number, end: number, shellWidth: number, express = false): void {
  slab(g, material, (start + end) / 2, 0, CABIN_CEILING_Z - .025, end - start, trainCeilingHalfWidth(shellWidth, express) * 2, .05).name = 'cabin-ceiling'
  // The outside skin faces away from the cabin; an inward shoulder lining closes
  // the space between the door header and the higher, continuous ceiling.
  const lining = (side: number, low: boolean): THREE.BufferGeometry => {
    const rows = low ? 3 : 12, positions: number[] = [], indices: number[] = []
    for (let row = 0; row <= rows; row++) {
      const z = DOOR_HEAD_Z + (CABIN_CEILING_Z - DOOR_HEAD_Z) * row / rows
      const y = row === rows ? trainCeilingHalfWidth(shellWidth, express)
        : (express ? dHalfWidth(z) : carShellAt(shellWidth, z, low).y) - .02
      for (const x of [start, end]) positions.push(x, side * y, z)
    }
    for (let row = 0; row < rows; row++) {
      const a = row * 2
      indices.push(...(side > 0 ? [a,a+1,a+2,a+1,a+3,a+2] : [a,a+2,a+1,a+1,a+2,a+3]))
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3))
    geometry.setIndex(indices); geometry.computeVertexNormals()
    return geometry
  }
  for (const side of [-1,1]) {
    const mesh = new THREE.Mesh(lining(side,false), material)
    mesh.name = 'cabin-roof-lining'
    setModelDetail(mesh, lining(side,true)); g.add(mesh)
  }
}

/**
 * A handrail or hanging strap is a tube on a short path: full detail samples it 16
 * times round a six-sided section. Low uses hollow flat strap loops and short
 * triangular tubes for rails. The path's own
 * ends (a rail's run, a strap's loop) are the tube's, not new geometry, so the shape
 * a passenger holds stays where it was.
 */
function tubeDetail(mesh: THREE.Mesh): void {
  const surface = mesh.geometry as THREE.TubeGeometry
  const p = surface.parameters
  setModelDetail(mesh, p.closed?trainStrapLow(p.path,p.radius):new THREE.TubeGeometry(p.path, Math.min(2,p.tubularSegments), p.radius, 3, false))
}

/** Benches, seat-end guards, handrails and lighting from the metro cabin references (§1.13). */
export function buildTrainInterior(g: THREE.Group, mats: ModelMaterials, start: number, end: number, bays: Array<[number, number]>, doors: number[], floor: THREE.Material, express = false, overheadSpan: [number, number] = [start, end], shellWidth?: number, refit: TrainCabinRefit = trainCabinRefitFor(mats)): void {
  const tube = (points: THREE.Vector3[], radius: number, mat: THREE.Material, name: string, closed = false): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal')
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, radius, 6, closed), mat)
    mesh.name = name
    tubeDetail(mesh)
    g.add(mesh)
    return mesh
  }
  const mid = (start + end) / 2
  const halfWidth = express ? dHalfWidth(CABIN_FLOOR_Z - .02) - .015
    : shellWidth !== undefined ? shellWidth / 2 - .045 : CABIN_HALF_W
  const floorShape = new THREE.Shape()
  // The lowered rail leaves the full bogie below the sill, including at doors.
  // Keep the passenger floor and thresholds continuous above the wheelsets.
  const left = start-mid, right = end-mid
  floorShape.moveTo(left,-halfWidth)
  floorShape.lineTo(right,-halfWidth);floorShape.lineTo(right,halfWidth)
  floorShape.lineTo(left,halfWidth);floorShape.closePath()
  const floorGeometry = new THREE.ExtrudeGeometry(floorShape,{depth:.02,bevelEnabled:false})
  floorGeometry.translate(0,0,.04)
  const floorMesh = new THREE.Mesh(floorGeometry,floor)
  floorMesh.position.set(mid,0,CABIN_FLOOR_Z-.06);floorMesh.name='cabin-floor';g.add(floorMesh)
  if(!express&&shellWidth!==undefined){
    const p=floorGeometry.attributes.position
    for(let i=0;i<p.count;i++){
      const limit=carShellAt(shellWidth,p.getZ(i)+floorMesh.position.z).y-.005
      p.setY(i,Math.sign(p.getY(i))*Math.min(Math.abs(p.getY(i)),limit))
    }
    floorGeometry.computeVertexNormals()
  }
  const aisle = slab(g, refit.aisle, mid, 0, CABIN_FLOOR_Z + .001, end - start, .77, .004)
  aisle.name = 'cabin-aisle-floor'; omitModelDetail(aisle)
  const ceiling = CABIN_CEILING_Z - .05
  const railMetal = refit.brushed
  const redGrip = refit.accent
  const light = refit.light
  const lightLength = overheadSpan[1] - overheadSpan[0] - .3
  const lightCentre = (overheadSpan[0] + overheadSpan[1]) / 2
  for (const side of [-1, 1]) {
    const y = side * (express ? 1.27 : halfWidth - .305)
    for (const [bay, [a, b]] of bays.entries()) {
      if (b - a < 1.2) continue
      // D stock mixes 2+2 transverse bays with longitudinal metro benches.
      if (express && bay % 2 === 0) {
        buildDTransverseBay(g, mats, refit, a, b, side)
        continue
      }
      const len = b - a - 0.14
      // Thin formed seat pan curves up into a backrest, rather than a solid box.
      const section = new THREE.Shape()
      section.moveTo(-0.27, 0.42)
      section.lineTo(0.19, 0.42)
      section.quadraticCurveTo(0.25, 0.42, 0.27, 0.53)
      section.lineTo(0.3, 0.94)
      section.lineTo(0.26, 0.94)
      section.lineTo(0.23, 0.54)
      section.quadraticCurveTo(0.21, 0.47, 0.17, 0.47)
      section.lineTo(-0.27, 0.47)
      section.closePath()
      const geometry = new THREE.ExtrudeGeometry(section, { depth: len, bevelEnabled: false, curveSegments: 8 })
      geometry.rotateY(Math.PI / 2)
      geometry.rotateX(Math.PI / 2)
      const seat = new THREE.Mesh(geometry, railMetal)
      seat.name = 'cabin-bench'
      // Mirror across the aisle without flipping the seat's height.
      seat.scale.y = side
      seat.position.set(a + 0.07, y, CABIN_FLOOR_Z)
      // The formed pan becomes one envelope at Low: a bench is read by the row it
      // makes down the car, not by the roll of its pan edge.
      boxModelDetail(seat)
      g.add(seat)
      slab(g, refit.lining, (a + b) / 2, y, CABIN_FLOOR_Z + 0.23, len - 0.18, 0.3, 0.35)
      for (const x of [a + 0.07, b - 0.07]) {
        const guardProfile = new THREE.Shape()
        guardProfile.moveTo(-0.29, 0.08)
        guardProfile.lineTo(-0.29, 0.43)
        guardProfile.quadraticCurveTo(-0.25, 0.68, -0.1, 0.79)
        guardProfile.lineTo(0.28, 1.03)
        guardProfile.lineTo(0.28, 0.08)
        guardProfile.closePath()
        const guardGeometry = new THREE.ExtrudeGeometry(guardProfile, { depth: 0.06, bevelEnabled: false, curveSegments: 12 })
        guardGeometry.rotateY(Math.PI / 2)
        guardGeometry.rotateX(Math.PI / 2)
        const guard = new THREE.Mesh(guardGeometry, refit.lining)
        guard.name = 'seat-end-panel'
        guard.scale.y = side
        guard.position.set(x - 0.03, y, CABIN_FLOOR_Z)
        panelModelDetail(guard,'x')
        g.add(guard)
        const rail = [
          new THREE.Vector3(x, y - side * 0.29, CABIN_FLOOR_Z + .42),
          new THREE.Vector3(x, y - side * 0.31, CABIN_FLOOR_Z + 0.58),
          new THREE.Vector3(x, y - side * 0.21, CABIN_FLOOR_Z + 1.1),
          new THREE.Vector3(x, y + side * .24, CABIN_FLOOR_Z + 1.45),
        ]
        tube(rail, .025, railMetal, 'seat-end-handrail')
        const curve = new THREE.CatmullRomCurve3(rail, false, 'centripetal')
        omitModelDetail(tube([.12, .25, .38].map(t => curve.getPoint(t)), .029, redGrip, 'seat-end-grip'), true)
        omitModelDetail(tube([
          new THREE.Vector3(x, y - side * .29, CABIN_FLOOR_Z + .43),
          new THREE.Vector3(x, y - side * .22, CABIN_FLOOR_Z + .65),
          new THREE.Vector3(x, y - side * .1, CABIN_FLOOR_Z + .79),
          new THREE.Vector3(x, y + side * .28, CABIN_FLOOR_Z + 1.03),
        ], .019, redGrip, 'seat-end-trim'), true)
      }
    }
    const railY = side * .52
    const railZ = 2.49
    const cove = slab(g, refit.lining, lightCentre, side * .83, ceiling - .013, lightLength, .204, .035)
    cove.name = 'cabin-light-cove'; omitModelDetail(cove)
    const airReturn = slab(g, mats.trainDark, lightCentre, side * .665, ceiling - .009, lightLength, .118, .022)
    airReturn.name = 'cabin-air-return'; omitModelDetail(airReturn)
    for (const offset of [-.036, 0, .036]) {
      const louver = slab(g, railMetal, lightCentre, side * (.665 + offset), ceiling - .019, lightLength, .008, .008)
      louver.name = 'cabin-air-return-louver'; omitModelDetail(louver)
    }
    for (const x of doors) {
      const hanger = slab(g, railMetal, x, railY, (ceiling + railZ) / 2, .029, .029, ceiling - railZ)
      hanger.name = 'cabin-rail-hanger'; omitModelDetail(hanger)
    }
    slab(g, light, lightCentre, side * .83, ceiling - .033, lightLength, .15, .025).name = 'cabin-light-strip'
    tube([new THREE.Vector3(overheadSpan[0] + .15, railY, railZ), new THREE.Vector3(overheadSpan[1] - .15, railY, railZ)], .025, railMetal, 'overhead-handrail')
    for (let x = overheadSpan[0] + 0.7; x < overheadSpan[1] - 0.3; x += 1.15) {
      // The strap's rubber hanger is the one fitting a passenger never reads at
      // Low quality; the loop below it is what the eye follows down the car.
      omitModelDetail(slab(g, mats.rubber, x, railY, railZ - .12, .035, .035, .2))
      tube([
        new THREE.Vector3(x, railY, railZ - .19),
        new THREE.Vector3(x - .1, railY, railZ - .34),
        new THREE.Vector3(x + .1, railY, railZ - .34),
      ], .018, redGrip, 'hanging-strap', true)
    }
  }
  for (const x of doors) {
    tube([new THREE.Vector3(x, 0, CABIN_FLOOR_Z), new THREE.Vector3(x, 0, ceiling - .022)], .027, railMetal, 'cabin-centre-pole')
    omitModelDetail(tube([new THREE.Vector3(x, 0, 1.54), new THREE.Vector3(x, 0, 2.13)], .031, redGrip, 'cabin-centre-grip'), true)
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(.034, .066, .1, 12), railMetal)
    foot.position.set(x, 0, CABIN_FLOOR_Z + .052)
    foot.rotation.x = Math.PI / 2
    foot.name = 'cabin-pole-foot'
    omitModelDetail(foot)
    g.add(foot)
    const radius = .32
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, .018, 6, 32), light)
    ring.name = 'cabin-ring-light'
    ring.position.set(x, 0, ceiling - .025)
    setModelDetail(ring, new THREE.TorusGeometry(radius, .018, 3, 8))
    g.add(ring)
  }
}
