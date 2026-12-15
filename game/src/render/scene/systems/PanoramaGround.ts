import * as THREE from 'three'
import { GROUND_Z, type GroundBounds } from '../../../sim/ground.ts'

export const STREET_TOP = GROUND_Z + 1
export const PHOTO_DEPTH = 440

/** Four trapezoids around the exact street footprint. The central opening
 * leaves the real chunks, including every excavation, in charge of depth. */
export class PanoramaGround extends THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  private readonly positions = new THREE.BufferAttribute(new Float32Array(8 * 3), 3)
  private readonly uv = new THREE.BufferAttribute(new Float32Array(8 * 2), 2)
  private bounds?: GroundBounds
  private radius = 0

  constructor(pavement: THREE.Material) {
    super(new THREE.BufferGeometry(), pavement)
    this.name = 'Panorama ground'
    this.visible = false
    this.frustumCulled = false
    this.raycast = () => {}
    this.geometry.setAttribute('position', this.positions)
    this.geometry.setAttribute('uv', this.uv)
    this.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(24).fill(1), 3))
    const normals = new THREE.BufferAttribute(new Float32Array(24), 3)
    const indices: number[] = []
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4
      normals.setZ(i, 1)
      normals.setZ(i + 4, 1)
      indices.push(i, i + 4, next + 4, i, next + 4, next)
    }
    this.geometry.setIndex(indices)
    this.geometry.setAttribute('normal', normals)
  }

  update(window: GroundBounds, camera: THREE.Camera): void {
    // Bound the visible frustum up to the photograph. Grow in powers of two
    // so even an unbounded pan rarely uploads the eight vertices.
    const projection = camera.projectionMatrix.elements
    const span = projection[15] === 1 ? 1 : PHOTO_DEPTH
    const depth = camera instanceof THREE.OrthographicCamera ? Math.max(PHOTO_DEPTH, -camera.near) : PHOTO_DEPTH
    const reach = camera.position.length() + depth + span * Math.hypot(1 / projection[0], 1 / projection[5])
    const required = Math.max(reach, Math.abs(window.x0), Math.abs(window.y0), window.x1 + 1, window.y1 + 1)
    if (this.bounds === window && required < this.radius) return
    this.bounds = window
    if (required >= this.radius) this.radius = 2 ** Math.ceil(Math.log2(required + 1))
    this.rectangle(0, window.x0, window.y0, window.x1 + 1, window.y1 + 1)
    this.rectangle(4, -this.radius, -this.radius, this.radius, this.radius)
    this.positions.needsUpdate = this.uv.needsUpdate = true
    this.geometry.boundingSphere = null
  }

  private rectangle(start: number, left: number, bottom: number, right: number, top: number): void {
    for (let i = 0; i < 4; i++) {
      const x = i === 0 || i === 3 ? left : right
      const y = i < 2 ? bottom : top
      this.positions.setXYZ(start + i, x, y, STREET_TOP)
      this.uv.setXY(start + i, x, y)
    }
  }
}
