import * as THREE from 'three'
import { currentModelDetail } from '../tierGeometry.ts'

type Vertex = { position: THREE.Vector3; normal: THREE.Vector3; front: THREE.Vector2; longitudinal: number }

export function cabPaneOutline(width: number, height: number, y: number, z: number, radius: number): THREE.Shape {
  const left = y - width / 2, right = y + width / 2, bottom = z - height / 2, top = z + height / 2
  const outline = new THREE.Shape()
  outline.moveTo(left + radius, bottom)
  outline.lineTo(right - radius, bottom)
  outline.quadraticCurveTo(right, bottom, right, bottom + radius)
  outline.lineTo(right, top - radius)
  outline.quadraticCurveTo(right, top, right - radius, top)
  outline.lineTo(left + radius, top)
  outline.quadraticCurveTo(left, top, left, top - radius)
  outline.lineTo(left, bottom + radius)
  outline.quadraticCurveTo(left, bottom, left + radius, bottom)
  return outline
}

function simplifyConvexContour(points: THREE.Vector2[], maxVertices = 8): THREE.Vector2[] {
  if (points.length <= maxVertices) return points
  const simplified: THREE.Vector2[] = []
  for (let i = 0; i < maxVertices; i++) {
    simplified.push(points[Math.floor(i * points.length / maxVertices)])
  }
  return simplified
}

/** Remove convex openings in the front or crown. A recess can stop at an interior plane. */
export function cutCabApertures(mesh: THREE.Mesh, apertures: THREE.Vector2[][], outward = 1, depthLimit?: number,
  projection: 'front' | 'plan' = 'front', lowApertures?: THREE.Vector2[][]): void {
  mesh.updateMatrix()
  const makeContours = (list: THREE.Vector2[][]) => list.map(points => ({
    points: THREE.ShapeUtils.isClockWise(points) ? [...points].reverse() : points,
    bounds: new THREE.Box2().setFromPoints(points),
  }))
  const detail = currentModelDetail()
  const activeApertures = detail === 'high'
    ? apertures
    : detail === 'balanced'
      ? apertures.map(points => simplifyConvexContour(points, 12))
      : (lowApertures ?? apertures.map(points => simplifyConvexContour(points, 8)))
  const contours = makeContours(activeApertures)
  const cutGeometry = (source: THREE.BufferGeometry, contours: ReturnType<typeof makeContours>) => {
    const positions = source.getAttribute('position'), normals = source.getAttribute('normal')
    const index = source.index, count = index?.count ?? positions.count
    const result: number[] = [], resultNormals: number[] = []
    const vertex = (i: number): Vertex => {
      const slot = index?.getX(i) ?? i
      const position = new THREE.Vector3().fromBufferAttribute(positions, slot)
      const world = position.clone().applyMatrix4(mesh.matrix)
      return {
        position, normal: new THREE.Vector3().fromBufferAttribute(normals, slot),
        front: projection === 'plan' ? new THREE.Vector2(world.x, world.y) : new THREE.Vector2(outward * world.y, world.z),
        longitudinal: projection === 'plan' ? world.z : outward * world.x,
      }
    }
    const emit = (polygon: Vertex[]) => {
      for (let i = 1; i < polygon.length - 1; i++) for (const p of [polygon[0], polygon[i], polygon[i + 1]]) {
        result.push(...p.position.toArray()); resultNormals.push(...p.normal.toArray())
      }
    }
    const bounds = new THREE.Box2()
    for (let i = 0; i < count; i += 3) {
      const triangle = [vertex(i), vertex(i + 1), vertex(i + 2)]
      let remaining = [triangle]
      bounds.setFromPoints(triangle.map(v => v.front))
      for (const { points, bounds: opening } of contours) if (bounds.intersectsBox(opening)) {
        const outside: Vertex[][] = []
        const planeCount = depthLimit === undefined ? points.length : points.length + 1
        for (let polygon of remaining) for (let edge = 0; edge < planeCount && polygon.length >= 3; edge++) {
          const a = points[edge], b = points[(edge + 1) % points.length]
          const distance = edge < points.length
            ? ({ front: p }: Vertex) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
            : (v: Vertex) => v.longitudinal - depthLimit!
          const inner: Vertex[] = [], outer: Vertex[] = []
          for (let j = 0; j < polygon.length; j++) {
            const v = polygon[j], w = polygon[(j + 1) % polygon.length]
            const dv = distance(v), dw = distance(w)
            ;(dv >= 0 ? inner : outer).push(v)
            if ((dv >= 0) !== (dw >= 0)) {
              const t = dv / (dv - dw)
              const crossing = {
                position: v.position.clone().lerp(w.position, t), normal: v.normal.clone().lerp(w.normal, t).normalize(),
                front: v.front.clone().lerp(w.front, t), longitudinal: THREE.MathUtils.lerp(v.longitudinal, w.longitudinal, t),
              }
              inner.push(crossing); outer.push(crossing)
            }
          }
          if (outer.length >= 3) outside.push(outer)
          polygon = inner
        }
        remaining = outside
      }
      for (const polygon of remaining) emit(polygon)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(result, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(resultNormals, 3))
    return geometry
  }
  const source = mesh.geometry
  mesh.geometry = cutGeometry(source, contours)
  source.dispose()
}
