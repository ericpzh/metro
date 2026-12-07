import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Rng } from '../../../sim/rng.ts'

const detailed = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()

/** Add lightweight folded blades to the web detail mesh while retaining the slab for picking and export. */
export function outdoorGrassGeometry(slab: THREE.BufferGeometry, variant?: string): THREE.BufferGeometry {
  const cached = detailed.get(slab)
  if (cached) return cached
  slab.computeBoundingBox()
  const top = slab.boundingBox!.max.z
  const rng = new Rng(0x47524153)
  const random = () => rng.next()
  const positions: number[] = [], colours: number[] = [], uvs: number[] = [], indices: number[] = []
  const recess = variant === 'stepping-stone' ? .010 : variant === 'grass-paver' ? .008
    : variant === 'meadow' ? .006 : variant === 'clover' ? .005 : 0
  const rootZ = top - (top < .01 && recess > 0 ? (variant === 'stepping-stone' || variant === 'grass-paver' ? .0008 : .0006) : recess) - .001

  const plant = (x: number, y: number, minX: number, maxX: number, minY: number, maxY: number) => {
    const yaw = (variant === 'striped' ? (y < 0 ? 0 : Math.PI) + (random() - .5) : random() * Math.PI * 2)
    const dx = Math.cos(yaw), dy = Math.sin(yaw)
    const width = .006 + random() * .006
    const height = (.035 + random() * .045) * (variant === 'meadow' ? 1.55 : variant === 'grass-paver' ? .77 : 1)
    const lean = .013 + random() * .024
    const base = new THREE.Color(variant === 'dry' ? 0x898042 : variant === 'clover' ? 0x376b32 : 0x527d34)
    const tip = new THREE.Color(variant === 'dry' ? 0xc2ae62 : variant === 'clover' ? 0x64a252 : 0x8ab655)
    const tint = .85 + random() * .26
    const offset = positions.length / 3
    const vertex = (across: number, bend: number, up: number) => {
      positions.push(THREE.MathUtils.clamp(x + dx * across - dy * bend, minX, maxX),
        THREE.MathUtils.clamp(y + dy * across + dx * bend, minY, maxY), rootZ + height * up)
      const colour = base.clone().lerp(tip, up).multiplyScalar(tint)
      colours.push(colour.r, colour.g, colour.b)
      uvs.push(.5, up)
    }
    vertex(-width, 0, 0)
    vertex(width, 0, 0)
    vertex(-width * .74, lean * .25, .54)
    vertex(0, lean * .25 - width * .42, .54)
    vertex(width * .74, lean * .25, .54)
    vertex(0, lean, 1)
    const triangles = [0, 2, 3, 0, 3, 1, 1, 3, 4, 2, 5, 3, 3, 5, 4]
    // Vary visible faces even when mower stripes constrain the direction of the lean.
    if (random() < .5) triangles.reverse()
    for (const index of triangles) indices.push(offset + index)
  }
  if (variant === 'grass-paver') {
    for (let py = -1; py <= 1; py++) for (let px = -1; px <= 1; px++) {
      const x = px / 3, y = py / 3
      for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
        plant(x + (col + random() - 2) * .052, y + (row + random() - 2) * .052,
          x - .12, x + .12, y - .12, y + .12)
      }
    }
  } else {
    for (let row = 0; row < 15; row++) for (let col = 0; col < 15; col++) {
      const x = -.5 + (col + .14 + random() * .72) / 15
      const y = -.5 + (row + .14 + random() * .72) / 15
      if (variant === 'stepping-stone' &&
          ((Math.abs(x + .20) < .26 && Math.abs(y + .22) < .20) ||
           (Math.abs(x - .20) < .26 && Math.abs(y - .22) < .20))) continue
      plant(x, y, -.5, .5, -.5, .5)
    }
  }
  const grass = new THREE.BufferGeometry()
  grass.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  grass.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  grass.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  grass.setIndex(indices)
  grass.computeVertexNormals()
  const geometry = mergeGeometries([slab, grass])!
  grass.dispose()
  detailed.set(slab, geometry)
  return geometry
}
