import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { pointInPolygon, type PlanPolygon } from '../../../sim/blockPlans.ts'
import { Rng } from '../../../sim/rng.ts'

const detailedHigh = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()
const detailedBalanced = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()
const MEADOW_FLOWERS = [
  [-.31, -.26, 0xf2cc42], [-.08, -.34, 0xf4f2e8], [.24, -.21, 0xe694b0], [-.25, .07, 0xf4f2e8],
  [.05, .02, 0xf0c438], [.33, .12, 0xf4f2e8], [-.14, .32, 0xe28ea9], [.21, .34, 0xf2cc42],
] as const
const CLOVER_FLOWERS = [
  [-.26, -.18, 0xeaf2e3], [.19, -.29, 0xe7efe0], [-.12, .24, 0xdde8d4], [.28, .17, 0xe3ecda],
] as const

/** Add lightweight folded blades to the web detail mesh while retaining the slab for picking and export. */
export function outdoorGrassGeometry(slab: THREE.BufferGeometry, variant?: string, detail: 'high' | 'balanced' = 'high'): THREE.BufferGeometry {
  const cache = detail === 'balanced' ? detailedBalanced : detailedHigh
  const cached = cache.get(slab)
  if (cached) return cached
  slab.computeBoundingBox()
  const grass = grassBlades(slab.boundingBox!.max.z, variant, detail)
  const geometry = mergeGeometries([slab, grass])!
  grass.dispose()
  cache.set(slab, geometry)
  return geometry
}

/** Add lightweight folded blades to a clipped lawn slab, keeping blades strictly inside `patches`. */
export function outdoorClippedGrassGeometry(
  slab: THREE.BufferGeometry,
  variant: string | undefined,
  detail: 'high' | 'balanced',
  patches: readonly (readonly number[])[],
): THREE.BufferGeometry {
  slab.computeBoundingBox()
  if (!slab.boundingBox || slab.boundingBox.isEmpty()) return slab.clone()
  const polys: PlanPolygon[] = []
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const path of patches) {
    if (path.length < 6) continue
    const poly: PlanPolygon = []
    for (let i = 0; i < path.length; i += 2) {
      const x = path[i], y = path[i + 1]
      poly.push([x, y])
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    polys.push(poly)
  }
  if (!polys.length) return slab.clone()
  const inside = (x: number, y: number): boolean => {
    for (const poly of polys) {
      if (pointInPolygon(x, y, poly, -0.015)) return true
    }
    return false
  }
  const tx0 = Math.floor(minX + 0.5 - 1e-6), tx1 = Math.floor(maxX + 0.5 - 1e-6)
  const ty0 = Math.floor(minY + 0.5 - 1e-6), ty1 = Math.floor(maxY + 0.5 - 1e-6)
  const grass = grassBlades(slab.boundingBox.max.z, variant, detail, inside, tx0, tx1, ty0, ty1)
  if (grass.getAttribute('position').count === 0) {
    grass.dispose()
    return slab.clone()
  }
  const geometry = mergeGeometries([slab, grass])!
  grass.dispose()
  return geometry
}

export function grassBlades(
  top: number,
  variant: string | undefined,
  detail: 'high' | 'balanced',
  filter?: (x: number, y: number) => boolean,
  tx0 = 0,
  tx1 = 0,
  ty0 = 0,
  ty1 = 0,
) {
  const balanced = detail === 'balanced'
  const rng = new Rng(0x47524153)
  const random = () => rng.next()
  const positions: number[] = [], colours: number[] = [], uvs: number[] = [], indices: number[] = []
  const recess = variant === 'stepping-stone' ? .010 : variant === 'grass-paver' ? .008 : 0
  const rootZ = top - (top < .01 && recess > 0 ? .0008 : recess) - .001

  const addVertex = (x: number, y: number, z: number, colour: THREE.Color) => {
    const index = positions.length / 3
    positions.push(x, y, z)
    colours.push(colour.r, colour.g, colour.b)
    uvs.push(.5, .5)
    return index
  }

  const plant = (x: number, y: number, minX: number, maxX: number, minY: number, maxY: number) => {
    const yaw = (variant === 'striped' ? (y < 0 ? 0 : Math.PI) + (random() - .5) : random() * Math.PI * 2)
    const dx = Math.cos(yaw), dy = Math.sin(yaw)
    const width = .006 + random() * .006
    const height = (.035 + random() * .045) * (variant === 'meadow' ? 1.55 : variant === 'grass-paver' ? .77 : 1)
    const lean = .013 + random() * .024
    const base = new THREE.Color(variant === 'dry' ? 0x898042 : variant === 'clover' ? 0x376b32 : 0x527d34)
    const tip = new THREE.Color(variant === 'dry' ? 0xc2ae62 : variant === 'clover' ? 0x64a252 : 0x8ab655)
    const tint = .85 + random() * .26
    const flip = random() < .5
    if (filter && !filter(x, y)) return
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
    if (flip) triangles.reverse()
    for (const index of triangles) indices.push(offset + index)
  }
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (variant === 'grass-paver') {
      const grid = balanced ? 3 : 4
      const step = balanced ? .068 : .052
      for (let py = -1; py <= 1; py++) for (let px = -1; px <= 1; px++) {
        const x = tx + px / 3, y = ty + py / 3
        for (let row = 0; row < grid; row++) for (let col = 0; col < grid; col++) {
          plant(x + (col + random() - grid / 2) * step, y + (row + random() - grid / 2) * step,
            x - .12, x + .12, y - .12, y + .12)
        }
      }
    } else {
      const grid = balanced ? 10 : 15
      for (let row = 0; row < grid; row++) for (let col = 0; col < grid; col++) {
        const lx = -.5 + (col + .14 + random() * .72) / grid
        const ly = -.5 + (row + .14 + random() * .72) / grid
        if (variant === 'stepping-stone' &&
            ((Math.abs(lx + .20) < .26 && Math.abs(ly + .22) < .20) ||
             (Math.abs(lx - .20) < .26 && Math.abs(ly - .22) < .20))) continue
        plant(tx + lx, ty + ly, tx - .5, tx + .5, ty - .5, ty + .5)
      }
    }
    if (!balanced && (variant === 'meadow' || variant === 'clover')) {
      const clover = variant === 'clover'
      const stem = new THREE.Color(clover ? 0x44743c : 0x658335)
      const center = new THREE.Color(clover ? 0xbacba4 : 0xd29532)
      for (const [baseX, baseY, colour] of clover ? CLOVER_FLOWERS : MEADOW_FLOWERS) {
        const x = tx + baseX + rng.range(-.025, .025), y = ty + baseY + rng.range(-.025, .025)
        const z = rootZ + (clover ? rng.range(.066, .090) : rng.range(.105, .148))
        const radius = clover ? rng.range(.015, .021) : rng.range(.024, .033)
        const rotation = rng.range(0, Math.PI * 2)
        if (filter && !filter(x, y)) continue
        const stalk = positions.length / 3
        for (let side = 0; side < 3; side++) {
          const angle = side * Math.PI * 2 / 3
          const dx = Math.cos(angle) * .0025, dy = Math.sin(angle) * .0025
          addVertex(x + dx, y + dy, rootZ, stem)
          addVertex(x + dx, y + dy, z, stem)
        }
        for (let side = 0; side < 3; side++) {
          const a = stalk + side * 2, b = stalk + (side + 1) % 3 * 2
          indices.push(a, b, a + 1, b, b + 1, a + 1)
        }
        const middle = addVertex(x, y, z + radius * .20, center)
        const petal = new THREE.Color(colour)
        for (let lobe = 0; lobe < 5; lobe++) {
          const angle = rotation + lobe * Math.PI * 2 / 5
          const left = addVertex(x + Math.cos(angle - .46) * radius * .66,
            y + Math.sin(angle - .46) * radius * .66, z, petal)
          const end = addVertex(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z + radius * .23, petal)
          const right = addVertex(x + Math.cos(angle + .46) * radius * .66,
            y + Math.sin(angle + .46) * radius * .66, z, petal)
          indices.push(middle, left, end, middle, end, right)
        }
      }
    }
  }
  const grass = new THREE.BufferGeometry()
  grass.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  grass.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  grass.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  grass.setIndex(indices)
  grass.computeVertexNormals()
  return grass
}
