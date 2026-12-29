import * as THREE from 'three'
import { resolvePool, type AnimeDrawKind } from './animeCrowdMaterial.ts'
import type { ModelDetail } from './detailPolicy.ts'

const groups = 4
const attributes = ['passengerPose', 'passengerActivity', 'animePart', 'animeTile']
const batches = new WeakMap<THREE.InstancedMesh, PassengerDraws>()

// Keep simulation slots, picking and appearance caches in their original order.
// Only the GPU draws are bucketed. Each child uses the same material and atlas.
export class PassengerDraws {
  private sizes?: Uint32Array
  private bucket = new Uint8Array(0)
  private counts = new Uint32Array(groups)
  private maxima = new Uint32Array(groups)
  private draws: (THREE.InstancedMesh | undefined)[] = []
  private mask?: number

  constructor(mesh: THREE.InstancedMesh, kind: AnimeDrawKind, detail: ModelDetail) {
    this.mesh = mesh
    this.kind = kind
    this.detail = detail
    batches.set(mesh, this)
    mesh.addEventListener('dispose', () => {
      for (const draw of this.draws) if (draw) this.release(draw)
      batches.delete(mesh)
    })
  }

  private readonly mesh: THREE.InstancedMesh
  private readonly kind: AnimeDrawKind
  private readonly detail: ModelDetail

  private release(draw: THREE.InstancedMesh) {
    this.mesh.remove(draw)
    draw.geometry.dispose()
    draw.dispose()
  }

  private allocate(capacity: number) {
    const source = this.mesh.geometry
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(source.index!.clone())
    for (const name of ['position', 'passengerVertex']) geometry.setAttribute(name, source.getAttribute(name).clone())
    for (const name of attributes) {
      geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage))
    }
    const draw = new THREE.InstancedMesh(geometry, this.mesh.material, capacity)
    draw.frustumCulled = false
    draw.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    draw.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.mesh.add(draw)
    return draw
  }

  update(sizes = resolvePool(this.kind, this.detail).drawCorners) {
    const mesh = this.mesh
    if (this.sizes !== sizes) {
      this.sizes = sizes
      this.bucket = new Uint8Array(sizes.length)
      const order = Array.from(sizes.keys()).sort((a,b) => sizes[a] - sizes[b])
      order.forEach((part, i) => { this.bucket[part] = Math.floor(i * groups / sizes.length) })
    }
    const parts = mesh.geometry.getAttribute('animePart')
    this.counts.fill(0)
    this.maxima.fill(0)
    // Small groups (especially drivers) only need an exact draw range.
    const split = mesh.count >= 16 && sizes.length > 0
    for (let i = 0; i < mesh.count; i++) {
      const part = parts.getX(i)
      const g = split ? this.bucket[part] ?? 0 : 0
      this.counts[g]++
      this.maxima[g] = Math.max(this.maxima[g], sizes[part] ?? mesh.geometry.index!.count)
    }
    const max = Math.max(...this.maxima)
    if (!split || this.counts.includes(mesh.count)) {
      for (const draw of this.draws) if (draw) draw.visible = false
      if (this.mask !== undefined) mesh.layers.mask = this.mask
      this.mask = undefined
      mesh.geometry.setDrawRange(0, max)
      return
    }

    // Layers only suppress the parent draw. Visibility still controls its subtree.
    this.mask ??= mesh.layers.mask
    mesh.layers.disableAll()
    for (let g = 0; g < groups; g++) {
      const count = this.counts[g]
      let draw = this.draws[g]
      if (!count) {
        if (draw) draw.visible = false
        continue
      }
      if (!draw || draw.instanceMatrix.count < count) {
        if (draw) this.release(draw)
        draw = this.draws[g] = this.allocate(Math.max(16, THREE.MathUtils.ceilPowerOfTwo(count)))
      }
      draw.visible = true
      draw.layers.mask = this.mask
      draw.renderOrder = mesh.renderOrder
      draw.geometry.setDrawRange(0, this.maxima[g])
      draw.count = 0
    }
    for (let i = 0; i < mesh.count; i++) {
      const draw = this.draws[this.bucket[parts.getX(i)] ?? 0]!
      const slot = draw.count++
      draw.instanceMatrix.copyAt(slot, mesh.instanceMatrix, i)
      draw.instanceColor!.copyAt(slot, mesh.instanceColor!, i)
      for (const name of attributes) {
        const dst = draw.geometry.attributes[name] as THREE.BufferAttribute
        dst.copyAt(slot, mesh.geometry.attributes[name] as THREE.BufferAttribute, i)
      }
    }
    for (const draw of this.draws) {
      if (!draw?.visible) continue
      draw.instanceMatrix.needsUpdate = true
      draw.instanceColor!.needsUpdate = true
      for (const name of attributes) draw.geometry.attributes[name].needsUpdate = true
    }
  }
}

export function updatePassengerDraws(mesh: THREE.InstancedMesh) {
  batches.get(mesh)?.update()
}
