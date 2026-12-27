import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { crewDoorTravel } from './driverMotion.ts'

// Local X points towards the nose, Y out of the cab, Z up. The guides stay on
// the jamb. The pin carrier translates, and only the door straps rotate.
export function crewHinges(express: boolean, side: number, material: THREE.Material) {
  const frame = new THREE.Group()
  frame.name = 'CrewDoorGuides'
  const stroke = crewDoorTravel(express)
  const guides: THREE.BufferGeometry[] = [], pins: THREE.BufferGeometry[] = [], straps: THREE.BufferGeometry[] = []
  const box = (parts: THREE.BufferGeometry[], x: number, y: number, z: number, w: number, d: number, h: number) =>
    parts.push(new THREE.BoxGeometry(w, d, h).translate(x, side * y, z))
  for (const height of [1.025, 1.515, 2.29]) {
    // Pick up the existing hinge pads on the short doors and follow D's bow.
    const reach = express ? (height < 1.1 ? .095 : .134) : .037
    box(guides, -.044, -stroke / 2, height, .038, stroke + .064, .098)
    for (const dz of [-.038, .038])
      box(guides, -.033, -stroke / 2, height + dz, .018, stroke + .064, .017)
    box(pins, -.018, 0, height, .044, .04, .056)
    pins.push(new THREE.CylinderGeometry(.015, .015, .126, 16).rotateX(Math.PI / 2).translate(0, 0, height))
    for (const dz of [-.047, .047]) {
      straps.push(new THREE.CylinderGeometry(.021, .021, .032, 16).rotateX(Math.PI / 2).translate(0, 0, height + dz))
      box(straps, .008, reach / 2, height + dz, .02, reach, .025)
    }
    box(straps, .023, reach, height, .048, .022, .117)
  }
  function part(name: string, shapes: THREE.BufferGeometry[]) {
    const mesh = new THREE.Mesh(mergeGeometries(shapes), material)
    for (const g of shapes) g.dispose()
    mesh.name = name
    mesh.userData.crewPanel = true
    return mesh
  }
  const carrier = part('CrewHingePins', pins)
  const leaves = part('CrewHingeStraps', straps)
  frame.add(part('CrewHingeTracks', guides), carrier)
  carrier.add(leaves)
  function pose(pull: number, swing: number) {
    carrier.position.y = -side * pull
    leaves.rotation.z = -side * swing
  }
  return { frame, pose }
}

