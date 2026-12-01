import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { attributeKey, bakedGeometry, BATCH_SOURCE_LAYER, geometryKey, equalGeometry } from './batchGeometry.ts'
import { batchStaticParts } from './batchStaticModule.ts'
import { modelDetailGeometry, setModelDetail } from './modelDetail.ts'

interface DoorBatch { mesh: THREE.InstancedMesh; sources: THREE.Mesh[] }

function usesTextureUv(material: THREE.Material): boolean {
  const m = material as THREE.MeshStandardMaterial
  return Boolean(m.map || m.alphaMap || m.roughnessMap || m.metalnessMap || m.normalMap || m.emissiveMap)
}

function staticAttrSignature(geometry: THREE.BufferGeometry, keepUv: boolean): string {
  return Object.entries(geometry.attributes)
    .filter(([name]) => keepUv || name !== 'uv')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, attr]) => `${name}:${attr.itemSize}:${attr.normalized}:${attr.array.constructor.name}`)
    .join('|')
}

function bakeStaticCopy(source: THREE.BufferGeometry, matrix: THREE.Matrix4, keepUv: boolean): THREE.BufferGeometry {
  const copy = bakedGeometry(source, matrix)
  if (!keepUv && copy.hasAttribute('uv')) copy.deleteAttribute('uv')
  return copy
}

/**
 * Collapse opaque static meshes across nested train sub-groups (displays, TVs,
 * gangways, bumpers, driver cabs, pantographs) into consist-root batches while
 * keeping moving door subtrees independent for `batchTrainDoors` and empty
 * named group anchors intact.
 */
export function batchTrainStatic(root: THREE.Group): void {
  const doors = (root.userData.doors ?? []) as THREE.Object3D[]
  const doorSet = new Set(doors)
  // Merge repeated opaque siblings inside each door leaf before instancing.
  for (const door of doors) batchStaticParts(door, new Set([door]), true)

  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  type Entry = { mesh: THREE.Mesh; local: THREE.Matrix4; keepUv: boolean }
  const buckets = new Map<string, Entry[]>()

  const collect = (parent: THREE.Object3D): void => {
    for (const child of parent.children) {
      if (doorSet.has(child)) continue
      if (child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh) &&
          !(child instanceof THREE.SkinnedMesh) && !(child instanceof THREE.BatchedMesh) &&
          !Array.isArray(child.material) && !child.material.transparent &&
          child.visible && child.children.length === 0 &&
          !Object.keys(child.userData).some(key => key !== 'lowDetailGeometry' && key !== 'coherentModelDetail')) {
        const geometry = child.geometry as THREE.BufferGeometry
        if (!Object.keys(geometry.morphAttributes).length &&
            geometry.drawRange.start === 0 && geometry.drawRange.count === Infinity) {
          const local = inverse.clone().multiply(child.matrixWorld)
          if (local.determinant() !== 0) {
            const keepUv = usesTextureUv(child.material)
            const key = `${child.material.uuid}/${staticAttrSignature(geometry, keepUv)}/${child.renderOrder}/${child.castShadow}/${child.receiveShadow}/${child.layers.mask}/${child.frustumCulled}/${child.userData.coherentModelDetail === true}`
            const bucket = buckets.get(key)
            if (bucket) bucket.push({ mesh: child, local, keepUv })
            else buckets.set(key, [{ mesh: child, local, keepUv }])
          }
        }
        continue
      }
      if (child.visible && child.children.length) collect(child)
    }
  }
  collect(root)

  for (const items of buckets.values()) {
    if (items.length < 2) continue
    const keepUv = items[0].keepUv
    const copies = items.map(({ mesh, local }) => bakeStaticCopy(mesh.geometry, local, keepUv))
    const geometry = mergeGeometries(copies)
    for (const copy of copies) copy.dispose()
    if (!geometry) continue
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    const first = items[0].mesh
    const merged = new THREE.Mesh(geometry, first.material)
    if (first.userData.coherentModelDetail) merged.userData.coherentModelDetail = true
    if (items.some(({ mesh }) => mesh.userData.lowDetailGeometry)) {
      const reduced: THREE.BufferGeometry[] = []
      for (const { mesh, local } of items) {
        const src = (mesh.userData.lowDetailGeometry as THREE.BufferGeometry | undefined) ?? mesh.geometry
        if ((src.index?.count ?? src.getAttribute('position').count) === 0) continue
        reduced.push(bakeStaticCopy(src, local, keepUv))
      }
      let detail: THREE.BufferGeometry | null
      if (reduced.length === 0) {
        detail = new THREE.BufferGeometry()
        for (const [name, attr] of Object.entries(geometry.attributes)) {
          detail.setAttribute(name, new THREE.BufferAttribute(new Float32Array(0), attr.itemSize, attr.normalized))
        }
      } else if (reduced.length === 1) {
        detail = reduced[0]
      } else {
        detail = mergeGeometries(reduced)
        for (const copy of reduced) copy.dispose()
      }
      if (detail) setModelDetail(merged, detail)
    }
    merged.renderOrder = first.renderOrder
    merged.castShadow = first.castShadow
    merged.receiveShadow = first.receiveShadow
    merged.layers.mask = first.layers.mask
    merged.frustumCulled = first.frustumCulled
    for (const { mesh } of items) {
      mesh.parent?.remove(mesh)
      mesh.geometry.dispose()
    }
    root.add(merged)
  }
}

/** Keep each transparent surface sortable inside a material batch. */
export function sortedBatch(sources: THREE.Mesh[], geometries: THREE.BufferGeometry[], material: THREE.Material, reserved: THREE.BufferGeometry[] = []): THREE.BatchedMesh {
  const vertices = [...geometries, ...reserved].reduce((n, g) => n + g.getAttribute('position').count, 0)
  const batch = new THREE.BatchedMesh(sources.length, vertices, 0, material)
  for (const geometry of geometries) {
    const id = batch.addGeometry(geometry)
    batch.addInstance(id)
  }
  batch.computeBoundingBox()
  batch.computeBoundingSphere()
  return batch
}

/** Door frames, panes and feet repeat exactly; each bank keeps its own motion. */
export function batchTrainDoors(root: THREE.Group): void {
  const doors = (root.userData.doors ?? []) as THREE.Mesh[]
  const buckets = new Map<string, THREE.Mesh[]>()
  for (const door of doors) door.traverseVisible(o => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.SkinnedMesh || o instanceof THREE.InstancedMesh || o instanceof THREE.BatchedMesh || Array.isArray(o.material) || o.layers.mask !== 1) return
    if (Object.keys(o.geometry.morphAttributes).length || o.geometry.drawRange.start !== 0 || o.geometry.drawRange.count !== Infinity) return
    // Opposite sides can have different kick-plate offsets; instance transforms
    // carry those offsets, while each repeated geometry stays in its own bucket.
    const key = `${o.material.uuid}|${geometryKey(o.geometry)}|${o.renderOrder}|${o.castShadow}|${o.receiveShadow}|${o.frustumCulled}`
    const bucket = buckets.get(key) ?? []
    bucket.push(o); buckets.set(key, bucket)
  })
  const batches: DoorBatch[] = []
  for (const sources of buckets.values()) {
    if (sources.length < 2) continue
    if (!sources.every(s => equalGeometry(s.geometry, sources[0].geometry))) continue
    const near = sources[0].geometry.clone()
    const mesh = new THREE.InstancedMesh(near, sources[0].material, sources.length)
    // Individual door panes must sort with each other, so use the sorted glass
    // path below instead of a single unsorted transparent instance draw.
    if ((sources[0].material as THREE.Material).transparent) { near.dispose(); mesh.dispose(); continue }
    // A door bank draws one shared leaf geometry, so its authored approximation
    // travels with the batch: the source keeps the exact leaf for picking.
    const low = modelDetailGeometry(sources[0])
    const far = low ? low.clone() : null
    if (far) mesh.userData.trainDoorDetail = { near, far }
    for (const source of sources) source.layers.set(BATCH_SOURCE_LAYER)
    mesh.renderOrder = sources[0].renderOrder
    mesh.castShadow = sources[0].castShadow; mesh.receiveShadow = sources[0].receiveShadow
    mesh.frustumCulled = sources[0].frustumCulled
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.userData.trainDoorBatch = true
    root.add(mesh)
    batches.push({ mesh, sources })
  }
  root.userData.trainDoorBatches = batches
  syncTrainDoorBatches(root)
}

interface GlassBatch { mesh: THREE.BatchedMesh; sources: THREE.Mesh[]; local: THREE.Matrix4[] }

/** Transparent glass/straps use per-surface depth sorting, including moving panes. */
export function batchTrainTransparent(root: THREE.Group): void {
  const transparent: THREE.Mesh[] = []
  root.traverseVisible(object => {
    if (object instanceof THREE.Mesh && !Array.isArray(object.material) && object.material.transparent) transparent.push(object)
  })
  batchSortedMovingParts(root, transparent)
}

/** Group a platform run's sliding leaves without baking their open/closed pose. */
export function batchPlatformDoors(root: THREE.Object3D): void {
  const leaves = root.userData.doors as THREE.Mesh[] | undefined
  if (!leaves?.length) return
  for (const { mesh } of batchSortedMovingParts(root, leaves)) mesh.raycast = () => {}
}

function batchSortedMovingParts(root: THREE.Object3D, candidates: readonly THREE.Mesh[]): GlassBatch[] {
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  const buckets = new Map<string, THREE.Mesh[]>()
  for (const o of candidates) {
    if (o instanceof THREE.SkinnedMesh || o instanceof THREE.InstancedMesh || o instanceof THREE.BatchedMesh || Array.isArray(o.material)) continue
    if (!o.visible || o.children.length || o.layers.mask !== 1) continue
    if (Object.keys(o.geometry.morphAttributes).length || o.geometry.drawRange.start !== 0 || o.geometry.drawRange.count !== Infinity) continue
    const key = `${o.material.uuid}|${attributeKey(o.geometry)}|${o.renderOrder}|${o.castShadow}|${o.receiveShadow}|${o.frustumCulled}|${o.userData.wall === true}`
    const sources = buckets.get(key) ?? []; sources.push(o); buckets.set(key, sources)
  }
  const batches: GlassBatch[] = []
  for (const sources of buckets.values()) {
    if (sources.length < 2) continue
    const identity = new THREE.Matrix4()
    const geometries = sources.map(s => bakedGeometry(s.geometry, identity))
    // Every pane keeps its exact source for picking; the batch also reserves its
    // authored Low variant, so a reduced car sorts and draws the same glass.
    const lows = sources.map(s => modelDetailGeometry(s))
    const distant = lows.some(Boolean) ? sources.map((s, i) => bakedGeometry(lows[i] ?? s.geometry, identity)) : []
    const mesh = sortedBatch(sources, geometries, sources[0].material as THREE.Material, distant)
    if (distant.length) {
      const nearIds = sources.map((_, i) => mesh.getGeometryIdAt(i))
      const farIds = distant.map(g => mesh.addGeometry(g))
      mesh.userData.trainGlassDetail = { nearIds, farIds }
    }
    geometries.forEach(g => g.dispose())
    mesh.renderOrder = sources[0].renderOrder
    mesh.castShadow = sources[0].castShadow; mesh.receiveShadow = sources[0].receiveShadow
    mesh.frustumCulled = sources[0].frustumCulled
    mesh.perObjectFrustumCulled = mesh.frustumCulled
    const local = sources.map(s => inverse.clone().multiply(s.matrixWorld))
    for (let i = 0; i < sources.length; i++) {
      sources[i].layers.set(BATCH_SOURCE_LAYER)
      mesh.setMatrixAt(i, local[i])
    }
    mesh.computeBoundingBox(); mesh.computeBoundingSphere()
    mesh.userData.trainGlassBatch = true
    if (sources[0].userData.wall === true) mesh.userData.wall = true
    root.add(mesh); batches.push({ mesh, sources, local })
  }
  root.userData.trainGlassBatches = batches
  return batches
}

/** Called only when a door pose changes, never when a consist merely translates. */
export function syncTrainDoorBatches(root: THREE.Object3D): void {
  const doors = root.userData.trainDoorBatches as DoorBatch[] | undefined
  const glass = root.userData.trainGlassBatches as GlassBatch[] | undefined
  if (!doors?.length && !glass?.length) return
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  for (const batch of doors ?? []) {
    for (let i = 0; i < batch.sources.length; i++) batch.mesh.setMatrixAt(i, inverse.clone().multiply(batch.sources[i].matrixWorld))
    batch.mesh.instanceMatrix.needsUpdate = true
    batch.mesh.computeBoundingBox(); batch.mesh.computeBoundingSphere()
  }
  for (const batch of glass ?? []) {
    for (let i = 0; i < batch.sources.length; i++) {
      const source = batch.sources[i]
      if (!source.userData.openSign && !source.parent?.userData.openSign) continue
      batch.mesh.setMatrixAt(i, inverse.clone().multiply(source.matrixWorld))
    }
    batch.mesh.computeBoundingBox(); batch.mesh.computeBoundingSphere()
  }
}
