import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Section } from './trainSection.ts'
import { crewDoorTravel } from './driverMotion.ts'

// X towards the nose, side * Y out of the cab, Z up. The top hinge's
// slotted carriage drives the door. The lower guides carry the same stroke.
export function crewHinges(express: boolean, side: number, material: THREE.Material, cover = material, section?:Section) {
  // A rigid door needs a straight pivot line. Set it inboard of the
  // innermost edge and bridge the gap with different length brackets.
  const inset=(z:number)=>section ? Math.max((section[0]-z)*section[2],(z-section[0])*section[1]) : 0
  const setback=Math.max(inset(.90),inset(2.49))
  const frame = new THREE.Group()
  frame.name = 'CrewDoorGuides'
  const stroke = crewDoorTravel(express), radius = .098, top = 2.29
  const guides: THREE.BufferGeometry[] = [], pins: THREE.BufferGeometry[] = [], straps: THREE.BufferGeometry[] = []
  const crank: THREE.BufferGeometry[] = []
  const channel: THREE.BufferGeometry[] = []
  const box = (parts: THREE.BufferGeometry[], x: number, y: number, z: number, w: number, d: number, h: number) =>
    parts.push(new THREE.BoxGeometry(w, d, h).translate(x, side * y, z))
  const axle = (parts: THREE.BufferGeometry[], x: number, y: number, z: number, r: number, length: number) =>
    parts.push(new THREE.CylinderGeometry(r, r, length, 16).rotateZ(Math.PI / 2).translate(x, side * y, z))

  for (const height of [1.025, 1.515, top]) {
    const drive = height === top
    // Housing against the jamb. The two lips leave a 40 mm slot for the shoe.
    const reach = express ? (height < 1.1 ? .076 : drive ? .105 : .094) : .022 + setback - inset(height)
    // Stand 2 mm proud of the jamb seal so the cover cannot share its plane.
    const back = drive ? -.103 : -.056, front = -.022
    const w = front - back, x = (front + back) / 2, y = -stroke / 2
    const h = drive ? .227 : .096, z = height + h / 2 - .048
    const extension = setback - inset(height)
    if(extension>0) box(guides,back+.009,.028+extension/2,z,.018,extension+.008,h-.012)
    box(guides, back + .004, y, z, .008, stroke + .04, h - .016)
    box(guides, x, y, height - .044, w, stroke + .04, .008)
    box(guides, x, y, height + h - .052, w, stroke + .04, .008)
    box(guides, x, -stroke - .026, z, w, .012, h)
    box(guides, x, .026, z, w, .012, h)
    box(guides, front - .004, y, height - .03, .008, stroke + .04, .02)
    box(guides, front - .004, y, height + h / 2 - .018, .008, stroke + .04, h - .076)
    // A recessed metal channel spans the entire stroke, with a stop at either end.
    for (const dz of [-.023, .023]) {
      box(channel, -.022, y, height + dz, .006, stroke + .048, .006)
      box(channel, -.031, y, height + dz * .74, .017, stroke + .04, .006)
    }
    for (const end of [-stroke - .023, .023])
      box(channel, -.022, end, height, .006, .006, .04)
    for (const dz of [-.034, h - .062]) {
      for (const end of [-stroke - .01, .01])
        axle(guides, front, end, height + dz, .0045, .004)
    }
    const shoe = drive ? -.094 : -.046
    box(pins, shoe / 2, 0, height, -shoe, .039, .026)
    box(pins, -.043, 0, height, .007, .039, .036)
    box(pins, shoe + .003, 0, height, .006, .038, .078)
    pins.push(new THREE.CylinderGeometry(.017, .017, .124, 16).rotateX(Math.PI / 2).translate(0, 0, height))
    // Rounded knuckles and a single folded shroud around both rotating arms.
    for (const dz of [-.047, .047])
      straps.push(new THREE.CylinderGeometry(.021, .021, .032, 16).rotateX(Math.PI / 2).translate(0, 0, height + dz))
    box(straps, .009, reach / 2 + .009, height, .021, reach - .008, .116)
    box(straps, .027, reach, height, .04, .022, .118)
  }

  // The roller moves vertically in the shoe's slot while the shoe travels
  // horizontally. The lever and its fixed axle fit inside the upper cover.
  axle(guides, -.069, -stroke / 2, top + .145, .01, .062)
  for (const dy of [-.014, .014])
    box(pins, -.076, dy, top + .05, .016, .009, .077)
  box(pins, -.076, 0, top + .088, .016, .037, .008)
  box(crank, 0, 0, -radius / 2, .014, .026, radius)
  axle(crank, 0, 0, 0, .021, .021)
  axle(crank, 0, 0, -radius, .016, .021)
  axle(crank, -.016, 0, -radius, .009, .038)

  function part(name: string, shapes: THREE.BufferGeometry[], finish = material) {
    const mesh = new THREE.Mesh(mergeGeometries(shapes), finish)
    for (const g of shapes) g.dispose()
    mesh.name = name
    mesh.userData.crewPanel = true
    return mesh
  }
  const carrier = part('CrewHingePins', pins)
  const leaves = part('CrewHingeStraps', straps, cover)
  const lever = part('CrewHingeLever', crank)
  lever.position.set(-.053, -side * stroke / 2, top + .145)
  frame.add(part('CrewHingeHousing', guides, cover), part('CrewHingeRails', channel), carrier, lever)
  carrier.add(leaves)
  function pose(pull: number, swing: number) {
    lever.rotation.x = side * Math.asin((stroke / 2 - pull) / radius)
    carrier.position.y = -side * pull
    leaves.rotation.z = -side * swing
  }
  pose(0, 0)
  function bindPivot(move:(delta:number)=>void) {
    let previous=0
    frame.userData.fitSection=(profile?:Section)=>{
      const next=crewHinges(express,side,material,cover,profile)
      for(const part of [leaves,frame.getObjectByName('CrewHingeHousing') as THREE.Mesh]){
        const replacement=next.frame.getObjectByName(part.name) as THREE.Mesh
        part.geometry.dispose()
        part.geometry=replacement.geometry
      }
      next.frame.traverse(node=>{
        if(node instanceof THREE.Mesh && node.name!==leaves.name && node.name!=='CrewHingeHousing') node.geometry.dispose()
      })
      move(next.setback-previous)
      previous=next.setback
    }
  }
  return { frame, pose, bindPivot, setback }
}
