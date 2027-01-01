import * as THREE from 'three'
import { turnoutAt, type TrackModule } from '../sim/track.ts'

export function outlineYaw(root:THREE.Object3D) {
  const yaw=root.rotation.z
  return Math.abs(Math.sin(2*yaw))>1e-8 || root.userData.module?.diversion ? yaw : 0
}

/** Measure children in the module's axes before projecting the centre back
 * to the scene. Unrotating a world AABB would retain its empty corners. */
export function orientedBounds(root:THREE.Object3D, yaw:number) {
  root.updateWorldMatrix(true,true)
  const inverse=new THREE.Matrix4().makeRotationZ(-yaw)
  const frame=new THREE.Matrix4(), part=new THREE.Box3(), box=new THREE.Box3()
  root.traverse(node=>{
    if (!(node instanceof THREE.Mesh)) return
    const shape=node instanceof THREE.InstancedMesh ? node : node.geometry
    if (!shape.boundingBox) shape.computeBoundingBox()
    if (shape.boundingBox) box.union(part.copy(shape.boundingBox).applyMatrix4(frame.multiplyMatrices(inverse,node.matrixWorld)))
  })
  if (!box.isEmpty()) {
    const centre=box.getCenter(new THREE.Vector3())
    box.translate(centre.clone().applyAxisAngle(new THREE.Vector3(0,0,1),yaw).sub(centre))
  }
  return box
}

/** Use the same normalized helper and material for both straight boxes and
 * swept beds. Only replace the unit wire when switching to/from a curve. */
export function fitOutline(helper:THREE.Box3Helper,box:THREE.Box3,root:THREE.Object3D) {
  const m=root.userData.module as TrackModule | undefined
  const curve=m?.type==='track' && m.diversion
  // A tight track outline sits inside the portal and platform walls. Draw
  // it as an overlay so it remains visible through the inspection cutaway.
  const material=helper.material as THREE.LineBasicMaterial
  material.transparent=m?.type==='track'
  material.depthTest=material.depthWrite=!material.transparent
  helper.rotation.z=outlineYaw(root)
  helper.box.copy(box)
  if (!curve && !helper.userData.curved) return
  helper.geometry.dispose()
  helper.userData.curved=!!curve
  if (!curve) {
    const unit=new THREE.Box3Helper(box)
    helper.geometry=unit.geometry
    ;(unit.material as THREE.Material).dispose()
    return
  }
  const p:number[]=[], lines:number[]=[]
  const steps=Math.ceil(m.w*2), cy=((m.d??1)-1)/2
  const origin=root.getWorldPosition(new THREE.Vector3())
  const centre=box.getCenter(new THREE.Vector3()).sub(origin).applyAxisAngle(new THREE.Vector3(0,0,1),-helper.rotation.z)
  const size=box.getSize(new THREE.Vector3())
  for(let i=0;i<=steps;i++) {
    const x=m.w*i/steps-.5
    const {shift,slope}=turnoutAt(m,x)
    for(const side of [-1,1]) {
      const lateral=side*(cy+.56)/Math.hypot(1,slope)
      const k=p.length/3
      for(const z of [-1,1]) p.push(2*(x-lateral*slope-centre.x)/size.x,2*(cy+shift+lateral-centre.y)/size.y,z)
      if(i) lines.push(k-4,k,k-3,k+1)
      if(i===0 || i===steps) {
        lines.push(k,k+1)
        if(side===1) lines.push(k-2,k,k-1,k+1)
      }
    }
  }
  helper.geometry=new THREE.BufferGeometry()
  helper.geometry.setAttribute('position',new THREE.Float32BufferAttribute(p,3))
  helper.geometry.setIndex(lines)
}
