import * as THREE from 'three'

const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0)

/** Repeated static surfaces keep their original picking meshes on layer 31.
 * Transparent instances sort as whole source meshes, just like the unbatched view.
 * Only the currently active LOD tier's geometry is allocated and kept in memory. */
export class StaticInstances extends THREE.InstancedMesh {
  private readonly ownedGeometry: THREE.BufferGeometry
  private readonly transforms: THREE.Matrix4[]
  private order: number[]
  private hidden = new Set<number>()
  private sortedView: number[] = []
  private readonly sourceCentre: THREE.Vector3
  private readonly sortMatrix = new THREE.Matrix4()

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[]) {
    const ownedGeometry = geometry.clone()
    super(ownedGeometry, material, matrices.length)
    this.ownedGeometry = ownedGeometry
    this.transforms = matrices.map(m => m.clone())
    this.order = matrices.map((_, i) => i)
    matrices.forEach((m, i) => this.setMatrixAt(i, m))
    this.computeBoundingBox(); this.computeBoundingSphere()
    this.sourceCentre = ownedGeometry.boundingSphere!.center.clone()
  }

  /** Sort transparent instances back-to-front against the draw camera. */
  updateDetail(camera: THREE.Camera): boolean {
    return this.sort(camera)
  }

  /** Hide specific source indices from rendering without rebuilding buffers. */
  setHiddenIndices(indices: ReadonlySet<number> | null): void {
    const next = indices && indices.size > 0 ? indices : null
    if (!next && this.hidden.size === 0) return
    let changed = false
    const slotOf = (source: number): number =>
      this.order[source] === source ? source : this.order.indexOf(source)
    for (const source of this.hidden) {
      if (next?.has(source)) continue
      const slot = slotOf(source)
      if (slot >= 0) {
        this.setMatrixAt(slot, this.transforms[source])
        changed = true
      }
    }
    if (next) {
      for (const source of next) {
        if (source < 0 || source >= this.transforms.length || this.hidden.has(source)) continue
        const slot = slotOf(source)
        if (slot >= 0) {
          this.setMatrixAt(slot, ZERO_MATRIX)
          changed = true
        }
      }
    }
    this.hidden = next ? new Set(next) : new Set()
    if (changed) this.instanceMatrix.needsUpdate = true
  }

  /** Keep raycasting stable against the committed transforms while preview-hidden. */
  override raycast(raycaster: THREE.Raycaster, intersects: THREE.Intersection[]): void {
    if (this.hidden.size === 0) {
      super.raycast(raycaster, intersects)
      return
    }
    const restored: Array<{ slot: number; source: number }> = []
    for (const source of this.hidden) {
      const slot = this.order[source] === source ? source : this.order.indexOf(source)
      if (slot < 0) continue
      this.setMatrixAt(slot, this.transforms[source])
      restored.push({ slot, source })
    }
    try {
      super.raycast(raycaster, intersects)
    } finally {
      for (const { slot } of restored) this.setMatrixAt(slot, ZERO_MATRIX)
    }
  }

  private sort(camera: THREE.Camera): boolean {
    if (!(this.material as THREE.Material).transparent) return false
    const view = this.sortMatrix.multiplyMatrices(camera.matrixWorldInverse, this.matrixWorld).elements
    if (this.sortedView.length === view.length && this.sortedView.every((value, i) => Math.abs(value - view[i]) <= 1e-7)) return false
    this.sortedView = view.slice()
    const depth = (i: number) => {
      const m = this.transforms[i].elements
      const c = this.sourceCentre
      const x = m[0] * c.x + m[4] * c.y + m[8] * c.z + m[12]
      const y = m[1] * c.x + m[5] * c.y + m[9] * c.z + m[13]
      const z = m[2] * c.x + m[6] * c.y + m[10] * c.z + m[14]
      return view[2] * x + view[6] * y + view[10] * z + view[14]
    }
    const order = this.order.slice().sort((a, b) => depth(a) - depth(b) || a - b)
    if (order.every((value, i) => value === this.order[i])) return false
    order.forEach((source, i) => this.setMatrixAt(i, this.hidden.has(source) ? ZERO_MATRIX : this.transforms[source]))
    this.instanceMatrix.needsUpdate = true
    this.order = order
    return true
  }

  override dispose(): void {
    this.ownedGeometry.dispose()
    super.dispose()
  }
}
