import * as THREE from 'three'
import type { Module } from '../sim/types.ts'

/** Repeat one exact roof model without rebuilding its geometry for every tile (§9.5). */
export function instanceRoofPreview(source: THREE.Object3D, modules: readonly Module[]): THREE.Group {
  const group = new THREE.Group()
  const first = modules[0]
  source.updateMatrixWorld(true)
  const matrix = new THREE.Matrix4()
  source.traverse(object => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    // Match placed equipment's spatial/storey buckets: a distant end of a long
    // run must not inherit the near end's detail decision. Store flat (dx, dy, dz)
    // offsets instead of allocating one Matrix4 per tile.
    const base = mesh.matrixWorld.elements
    const bx = base[12], by = base[13], bz = base[14]
    const buckets = new Map<string, { z: number; coords: number[] }>()
    for (const piece of modules) {
      const dx = piece.x - first.x
      const dy = piece.y - first.y
      const dz = piece.z - first.z
      const key = `${Math.floor((bx + dx) / 16)},${Math.floor((by + dy) / 16)}|${piece.z}`
      let bucket = buckets.get(key)
      if (!bucket) { bucket = { z: piece.z, coords: [] }; buckets.set(key, bucket) }
      bucket.coords.push(dx, dy, dz)
    }
    let owner = true
    matrix.copy(mesh.matrixWorld)
    for (const bucket of buckets.values()) {
      const count = bucket.coords.length / 3
      const instances = new THREE.InstancedMesh(mesh.geometry, mesh.material, count)
      instances.userData.previewModuleZ = bucket.z
      instances.userData.sharedGeometry = mesh.userData.sharedGeometry === true || !owner
      owner = false
      instances.renderOrder = mesh.renderOrder
      instances.frustumCulled = false
      const coords = bucket.coords
      for (let i = 0; i < count; i++) {
        const j = i * 3
        matrix.elements[12] = bx + coords[j]
        matrix.elements[13] = by + coords[j + 1]
        matrix.elements[14] = bz + coords[j + 2]
        instances.setMatrixAt(i, matrix)
      }
      instances.instanceMatrix.needsUpdate = true
      group.add(instances)
    }
  })
  return group
}
