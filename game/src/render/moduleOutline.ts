import * as THREE from 'three'
import { turnoutAt, type TrackModule } from '../sim/track.ts'
import { roadFrame, type Road } from '../sim/roads.ts'

const _forward = new THREE.Vector3()
const _side = new THREE.Vector3()
const _corner = new THREE.Vector3()
const _vertex = new THREE.Vector3()
const _inst = new THREE.Matrix4()
const _instFrame = new THREE.Matrix4()
const _localRay = new THREE.Ray()
const _zAxis = new THREE.Vector3(0, 0, 1)

/**
 * True when the upper-left 3x3 of `m` maps each basis axis onto a single
 * coordinate axis (translation, scale, and 90° rotations). In that case
 * projecting the 8 corners of `geometry.boundingBox` is identical to
 * projecting every vertex.
 */
function isAxisAligned3x3(m: THREE.Matrix4): boolean {
  const e = m.elements
  for (let col = 0; col < 3; col++) {
    let nonZero = 0
    if (Math.abs(e[col * 4]) > 1e-5) nonZero++
    if (Math.abs(e[col * 4 + 1]) > 1e-5) nonZero++
    if (Math.abs(e[col * 4 + 2]) > 1e-5) nonZero++
    if (nonZero > 1) return false
  }
  return true
}

function expandBoxByBBox(target: THREE.Box3, bbox: THREE.Box3, matrix: THREE.Matrix4): void {
  const { min, max } = bbox
  for (let i = 0; i < 8; i++) {
    _corner.set(
      (i & 1) ? max.x : min.x,
      (i & 2) ? max.y : min.y,
      (i & 4) ? max.z : min.z,
    ).applyMatrix4(matrix)
    target.expandByPoint(_corner)
  }
}

function expandBoxByGeometry(target: THREE.Box3, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
  if (isAxisAligned3x3(matrix)) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
      expandBoxByBBox(target, geometry.boundingBox, matrix)
    }
    return
  }
  const pos = geometry.getAttribute('position')
  if (!pos || pos.count === 0) return
  for (let i = 0; i < pos.count; i++) {
    _vertex.fromBufferAttribute(pos, i).applyMatrix4(matrix)
    target.expandByPoint(_vertex)
  }
}

/**
 * Horizontal native yaw of `root`, extracted from its quaternion so inclined
 * assemblies (such as 30°-pitched escalators) keep their true plan heading.
 */
export function outlineYaw(root: THREE.Object3D): number {
  const mod = root.userData.module as { type?: string; diversion?: unknown } | undefined
  if (mod?.type === 'road') {
    const f = roadFrame(mod as Road)
    return !f.aligned ? f.angle : 0
  }
  _forward.set(1, 0, 0).applyQuaternion(root.quaternion)
  let yaw: number
  if (Math.hypot(_forward.x, _forward.y) > 1e-6) {
    yaw = Math.atan2(_forward.y, _forward.x)
  } else {
    _side.set(0, 1, 0).applyQuaternion(root.quaternion)
    yaw = Math.atan2(-_side.x, _side.y)
  }
  return Math.abs(Math.sin(2 * yaw)) > 1e-8 || root.userData.module?.diversion ? yaw : 0
}

export interface OrientedBoundsOptions {
  readonly excludeExitLift?: boolean
  readonly extraRoots?: readonly THREE.Object3D[]
}

/**
 * Measure children in the module's native axes before projecting the centre back
 * to the scene. Unrotating a world AABB would retain its empty corners; projecting
 * actual vertices whenever a child transform is non-axis-aligned relative to `yaw`
 * guarantees the box stays strictly confined to rendered geometry.
 */
export function orientedBounds(root: THREE.Object3D, yaw: number, options?: OrientedBoundsOptions): THREE.Box3 {
  root.updateWorldMatrix(true, true)
  const excludeExitLift = options?.excludeExitLift === true
  const inverse = new THREE.Matrix4().makeRotationZ(-yaw)
  const frame = new THREE.Matrix4()
  const box = new THREE.Box3()

  const visit = (node: THREE.Object3D): void => {
    if (excludeExitLift && typeof node.userData.exitLiftId === 'string') return
    if (node.name === 'preview-direction-arrow') return
    if (node instanceof THREE.InstancedMesh) {
      const geo = node.geometry
      for (let i = 0; i < node.count; i++) {
        node.getMatrixAt(i, _inst)
        _instFrame.multiplyMatrices(inverse, node.matrixWorld).multiply(_inst)
        expandBoxByGeometry(box, geo, _instFrame)
      }
    } else if (node instanceof THREE.Mesh || node instanceof THREE.LineSegments) {
      if (node.geometry) {
        frame.multiplyMatrices(inverse, node.matrixWorld)
        expandBoxByGeometry(box, node.geometry, frame)
      }
    }
    for (const child of node.children) visit(child)
  }

  visit(root)
  if (options?.extraRoots) {
    for (const extra of options.extraRoots) {
      extra.updateWorldMatrix(true, true)
      visit(extra)
    }
  }
  if (!box.isEmpty() && yaw !== 0) {
    const centre = box.getCenter(new THREE.Vector3())
    box.translate(centre.clone().applyAxisAngle(_zAxis, yaw).sub(centre))
  }
  return box
}

/**
 * Test a world-space ray against an oriented box returned by `orientedBounds`
 * (whose centre is in world space and whose extents lie along `yaw`).
 * Returns the world-space intersection point written to `target`, or null.
 */
export function intersectOrientedBounds(
  ray: THREE.Ray,
  box: THREE.Box3,
  yaw: number,
  target: THREE.Vector3,
): THREE.Vector3 | null {
  if (box.isEmpty()) return null
  if (Math.abs(yaw) <= 1e-8) return ray.intersectBox(box, target)
  const centre = box.getCenter(new THREE.Vector3())
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
  const localBox = new THREE.Box3(half.clone().negate(), half)
  _localRay.origin.copy(ray.origin).sub(centre).applyAxisAngle(_zAxis, -yaw)
  _localRay.direction.copy(ray.direction).applyAxisAngle(_zAxis, -yaw)
  const hit = _localRay.intersectBox(localBox, target)
  if (!hit) return null
  return target.applyAxisAngle(_zAxis, yaw).add(centre)
}

/** Return the 8 world-space corners of an oriented box produced by `orientedBounds`. */
export function orientedBoxCorners(box: THREE.Box3, yaw: number): THREE.Vector3[] {
  const centre = box.getCenter(new THREE.Vector3())
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
  const corners: THREE.Vector3[] = []
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const p = new THREE.Vector3(sx * half.x, sy * half.y, sz * half.z)
        if (Math.abs(yaw) > 1e-8) p.applyAxisAngle(_zAxis, yaw)
        p.add(centre)
        corners.push(p)
      }
    }
  }
  return corners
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
