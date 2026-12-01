import * as THREE from 'three'
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js'
import { setModelDetail } from '../../modelDetail.ts'
import { cabShellGeometry } from './TrainShell.ts'
import { CabFrontSurface } from './CabFrontSurface.ts'

const frontSurfaces = new WeakMap<THREE.Mesh, CabFrontSurface>()

type Vertex = { p: THREE.Vector3; n: THREE.Vector3 }

export type CabPaintRegion = THREE.Vector2[] | {
  /** Convex outline in longitudinal shell coordinates and height above rail. */
  outline: THREE.Vector2[]
  side: -1 | 1
  minHalfWidth: number
}

function insetLampOutline(points: THREE.Vector2[], margin: number): THREE.Vector2[] {
  const winding = THREE.ShapeUtils.isClockWise(points) ? -1 : 1
  const normals = points.map((point, i) => {
    const next = points[(i + 1) % points.length]
    return new THREE.Vector2(point.y - next.y, next.x - point.x).normalize().multiplyScalar(winding)
  })
  // Meet neighbouring parallel segments at their shared inset corner.
  let rim = points.map((point, i) => {
    const a = normals[(i + normals.length - 1) % normals.length], b = normals[i]
    return point.clone().addScaledVector(a.clone().add(b), margin / (1 + a.dot(b)))
  })
  // Radii smaller than the inset can leave loops at the rounded tips. Keep
  // the longer path at each crossing so the inset rounds off cleanly.
  let trimmed = true
  while (trimmed) {
    trimmed = false
    const n = rim.length
    crossing: for (let i = 0; i < n; i++) {
      const a = rim[i], ab = rim[(i + 1) % n].clone().sub(a)
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue
        const c = rim[j], cd = rim[(j + 1) % n].clone().sub(c)
        const cross = ab.cross(cd)
        if (Math.abs(cross) < 1e-12) continue
        const ac = c.clone().sub(a)
        const t = ac.cross(cd) / cross, u = ac.cross(ab) / cross
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue
        const join = a.clone().addScaledVector(ab, t)
        rim = j - i <= n / 2
          ? [...rim.slice(0, i + 1), join, ...rim.slice(j + 1)]
          : [join, ...rim.slice(i + 1, j + 1)]
        trimmed = true
        break crossing
      }
    }
  }
  return rim
}

/** Lay out the lights from the actual swept face of the housing. */
export function cabLampBand(outline: THREE.Shape, side: number) {
  const points = outline.getPoints(16).map(p => new THREE.Vector2(p.x * side, p.y))
  if (points[0].equals(points[points.length - 1])) points.pop()
  const min = Math.min(...points.map(p => p.x)), max = Math.max(...points.map(p => p.x))
  const edgesAt = (y: number): [bottom: number, top: number] => {
    const heights = points.flatMap((a, i) => {
      const b = points[(i + 1) % points.length]
      return (a.x <= y && y < b.x) || (b.x <= y && y < a.x)
        ? [THREE.MathUtils.lerp(a.y, b.y, (y - a.x) / (b.x - a.x))] : []
    })
    return [Math.min(...heights), Math.max(...heights)]
  }
  const centreHeight = (y: number) => {
    const [bottom, top] = edgesAt(y)
    return (bottom + top) / 2
  }
  const inset = insetLampOutline(points, .024)
  const endLens = (cut: number, end: 'inner' | 'outer') => {
    const y = THREE.MathUtils.lerp(min, max, cut)
    const middle = centreHeight(y)
    // Close the lens across the band, perpendicular to its local centreline.
    const run = .02
    const slope = (centreHeight(y + run) - centreHeight(y - run)) / (2 * run)
    const sign = end === 'inner' ? -1 : 1
    const distance = (p: THREE.Vector2) => sign * (p.x - y + slope * (p.y - middle))
    const rim = inset.flatMap((p, i) => {
      const q = inset[(i + 1) % inset.length], dp = distance(p), dq = distance(q)
      const retained = dp >= 0 ? [p] : []
      if ((dp >= 0) !== (dq >= 0)) retained.push(p.clone().lerp(q, dp / (dp - dq)))
      return retained
    })
    const shape = new THREE.Shape(rim.map(p => new THREE.Vector2(side * p.x, p.y)))
    shape.closePath()
    return shape
  }
  return { centreHeight, endLens }
}

/** Split the existing skin at paint boundaries. The colours share the
 * original surface; there are no stacked mask/bumper solids or hidden skins. */
export function cabSkinGeometry(width: number, segments = 5, paintRegions?: CabPaintRegion[],
  frontFacingOnly = false): THREE.BufferGeometry[] {
  const source = cabShellGeometry(width, segments)
  const p = source.getAttribute('position'), n = source.getAttribute('normal')
  const contour = (halfWidth: number, bottom: number, top: number, radius: number) => {
    const points: THREE.Vector2[] = []
    for (const [y, z, start] of [[halfWidth-radius, top-radius, 0], [-halfWidth+radius, top-radius, 90],
      [-halfWidth+radius, bottom+radius, 180], [halfWidth-radius, bottom+radius, 270]]) {
      for (let i = 0; i <= 8; i++) {
        const angle = (start + i * 90 / 8) * Math.PI / 180
        points.push(new THREE.Vector2(y + radius * Math.cos(angle), z + radius * Math.sin(angle)))
      }
    }
    return points
  }
  const regions = paintRegions ?? [contour(width * .43, 1.13, 3.03, .26), contour(width * .43, .86, 1.12, .11)]
  const positions: number[][] = Array.from({ length: regions.length + 1 }, () => [])
  const normals: number[][] = Array.from({ length: positions.length }, () => [])
  const emit = (polygon: Vertex[], material: number) => {
    for (let j = 1; j + 1 < polygon.length; j++) for (const v of [polygon[0], polygon[j], polygon[j+1]]) {
      positions[material].push(v.p.x, v.p.y, v.p.z)
      normals[material].push(v.n.x, v.n.y, v.n.z)
    }
  }
  for (let i = 0; i < p.count; i += 3) {
    const triangle = [0,1,2].map(j=>({p:new THREE.Vector3().fromBufferAttribute(p,i+j),n:new THREE.Vector3().fromBufferAttribute(n,i+j)}))
    // A front projection must skip the long roof and side faces, which have
    // no area in the front view. Side patches have their own lateral limit.
    const [{ p: a }, { p: b }, { p: c }] = triangle
    const front = !frontFacingOnly || (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y) > 1e-8
    let remaining = [triangle]
    if (triangle.some(v=>v.p.x > .9)) for (const [region, paint] of regions.entries()) {
      const side = Array.isArray(paint) ? undefined : paint
      if (side ? triangle.every(v => v.p.y * side.side < side.minHalfWidth) : !front) continue
      const boundary = Array.isArray(paint) ? paint : paint.outline
      const outside: Vertex[][] = []
      for (const polygon of remaining) {
        let inside = polygon
        const planes = boundary.length + (side ? 1 : 0)
        for (let edge = 0; edge < planes && inside.length; edge++) {
          const a = boundary[edge], b = boundary[(edge+1)%boundary.length]
          const distance = edge === boundary.length && side
            ? (v: Vertex) => side.side * v.p.y - side.minHalfWidth
            : (v: Vertex) => (b.x-a.x)*(v.p.z+1.82-a.y) - (b.y-a.y)*((side ? v.p.x : v.p.y)-a.x)
          const next: Vertex[] = [], cut: Vertex[] = []
          for (let j = 0; j < inside.length; j++) {
            const v = inside[j], w = inside[(j+1)%inside.length], dv = distance(v), dw = distance(w)
            ;(dv >= 0 ? next : cut).push(v)
            if ((dv >= 0) !== (dw >= 0)) {
              const t = dv/(dv-dw), crossing = {p:v.p.clone().lerp(w.p,t), n:v.n.clone().lerp(w.n,t).normalize()}
              next.push(crossing); cut.push(crossing)
            }
          }
          if (cut.length >= 3) outside.push(cut)
          inside = next
        }
        emit(inside, region+1)
      }
      remaining = outside
    }
    for (const polygon of remaining) emit(polygon, 0)
  }
  source.dispose()
  return positions.map((values,i)=>{
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(values,3))
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals[i],3))
    return geometry
  })
}

/** Embed glazing and fittings in the same curved skin before applying its rake. */
export function seatCabFront(mesh: THREE.Mesh, shell: THREE.Mesh, nose: number, outward: number,
  reference: number, lift: number, thicknessScale = .03): void {
  // Sample interiors as well as edges: a single large front triangle would
  // chord across the rounded shoulder and disappear behind the painted shell.
  const source = mesh.geometry, low = mesh.userData.lowDetailGeometry as THREE.BufferGeometry | undefined
  const detailed = new TessellateModifier(.12, 8).modify(source)
  const reduced = low ? new TessellateModifier(.55, 2).modify(low) : undefined
  source.dispose(); mesh.geometry = detailed
  if (reduced) setModelDetail(mesh, reduced)
  mesh.updateMatrix(); shell.updateMatrixWorld(true)
  const inverse = mesh.matrix.clone().invert(), point = new THREE.Vector3()
  let surface = frontSurfaces.get(shell)
  if (!surface) { surface = new CabFrontSurface(shell.geometry); frontSurfaces.set(shell, surface) }
  const inverseShell = shell.matrixWorld.clone().invert()
  const ray = new THREE.Ray(), hit = new THREE.Vector3()
  const cache: Map<string,number> = shell.userData.frontSamples ??= new Map<string,number>()
  for (const geometry of [mesh.geometry, mesh.userData.lowDetailGeometry as THREE.BufferGeometry | undefined]) {
    if (!geometry) continue
    const p = geometry.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrix)
      const key = `${point.y.toFixed(6)},${point.z.toFixed(6)}`
      let x = cache.get(key)
      if (x === undefined) {
        ray.origin.set(nose+outward*4,point.y,point.z)
        ray.direction.set(-outward,0,0)
        ray.applyMatrix4(inverseShell)
        if (!surface.intersect(ray, hit)) throw new Error('Cab fitting lies outside its shell')
        x = hit.applyMatrix4(shell.matrixWorld).x
        cache.set(key,x)
      }
      point.x = x + outward * (lift + (outward*(point.x-nose)-reference)*thicknessScale)
      point.applyMatrix4(inverse); p.setXYZ(i,point.x,point.y,point.z)
    }
    p.needsUpdate = true
    geometry.computeBoundingBox(); geometry.computeBoundingSphere()
  }
}
