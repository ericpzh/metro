import * as THREE from 'three'
import { isLowDetail } from './models/tierGeometry.ts'

/** Print static, coplanar coloured artwork onto a single quad in Low detail.
 * High and Balanced retain their original vector meshes untouched; Low replaces
 * them immediately with a 128 px/m canvas quad and disposes the temporary vectors.
 */
export function planarArtworkDetail(
  parent: THREE.Group, artwork: readonly THREE.Object3D[],
  width: number, height: number, y: number, z: number, rear: boolean,
  own: (material: THREE.MeshBasicMaterial) => THREE.MeshBasicMaterial,
): void {
  if (!isLowDetail()) return
  // CPU-only placement/bounds probes have no canvas and keep the vector graph.
  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(128, Math.ceil(width * 128)); canvas.height = Math.max(128, Math.ceil(height * 128))
  const context = canvas.getContext('2d')!
  parent.updateMatrixWorld(true)
  const inverse = parent.matrixWorld.clone().invert()
  const meshes: THREE.Mesh[] = []
  for (const root of artwork) root.traverse(object => { if (object instanceof THREE.Mesh) meshes.push(object) })
  meshes.sort((a, b) => a.renderOrder - b.renderOrder)
  const point = new THREE.Vector3()
  for (const mesh of meshes) {
    const material = mesh.material as THREE.MeshBasicMaterial
    const transform = inverse.clone().multiply(mesh.matrixWorld)
    const source = mesh.geometry, position = source.getAttribute('position')
    const count = source.index?.count ?? position.count
    context.fillStyle = material.color.getStyle(); context.globalAlpha = material.opacity
    for (let i = 0; i < count; i += 3) {
      context.beginPath()
      for (let j = 0; j < 3; j++) {
        const index = source.index ? source.index.getX(i + j) : i + j
        point.fromBufferAttribute(position, index).applyMatrix4(transform)
        const x = ((rear ? -point.x : point.x) / width + .5) * canvas.width
        const v = (.5 - (point.z - z) / height) * canvas.height
        if (j === 0) context.moveTo(x, v); else context.lineTo(x, v)
      }
      context.closePath(); context.fill()
    }
    mesh.geometry.dispose()
  }
  for (const root of artwork) root.removeFromParent()
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace
  const material = own(new THREE.MeshBasicMaterial({ map: texture }))
  const print = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
  print.name = 'low-planar-artwork'
  print.rotation.order = 'ZXY'
  print.rotation.x = Math.PI / 2
  if (rear) print.rotation.z = Math.PI
  print.position.set(0, y, z)
  parent.add(print)
}
