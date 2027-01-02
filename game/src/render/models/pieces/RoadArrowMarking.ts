import * as THREE from 'three'
import type { RoadTurn } from '../../../sim/roadLaneMovements.ts'
import { ROAD_PAINT_TILE_METRES } from './RoadSurfaceTextures.ts'

/**
 * GB 5768.3 Chinese urban directional arrow contours (local +Y forward, +X driver's right,
 * 3.0 m reference length at scale = 1). Shared polygon contours also mirrored in Unity's
 * `StationRoadView.cs`.
 */
export function roadArrowPolygons(turns: readonly RoadTurn[]): Array<readonly (readonly [number, number])[]> {
  const hasS = turns.includes('straight')
  const hasL = turns.includes('left')
  const hasR = turns.includes('right')
  const mirror = (pts: readonly (readonly [number, number])[]) =>
    pts.map(([x, y]) => [-x, y] as const).reverse()

  // Sleek elongated GB 5768.3 straight arrow: 3.0 m tall, 0.24 m stem, 0.92 m × 1.07 m head.
  const straightFull: readonly (readonly [number, number])[] = [
    [-0.12, -1.45], [0.12, -1.45], [0.12, 0.48], [0.46, 0.48], [0, 1.55], [-0.46, 0.48], [-0.12, 0.48],
  ]

  // Pure 90-degree curved-elbow turn arrow (左转 / 右转).
  const pureLeft: readonly (readonly [number, number])[] = [
    [0.10, -1.45], [0.36, -1.45], [0.36, 0.12], [0.33, 0.42], [0.22, 0.68], [0.02, 0.86],
    [-0.24, 0.94], [-0.44, 0.94], [-0.44, 1.24], [-1.14, 0.78], [-0.44, 0.32], [-0.44, 0.62],
    [-0.22, 0.62], [-0.04, 0.54], [0.06, 0.38], [0.10, 0.14],
  ]

  // Split left-half of a T-junction left+right arrow (no coplanar overlap along x = 0).
  const splitStem: readonly (readonly [number, number])[] = [
    [-0.13, -1.45], [0.13, -1.45], [0.13, -0.05], [-0.13, -0.05],
  ]
  const splitLeftArm: readonly (readonly [number, number])[] = [
    [-0.13, -0.05], [0, -0.05], [0, 0.74], [-0.12, 0.84], [-0.28, 0.90], [-0.48, 0.92],
    [-0.48, 1.20], [-1.14, 0.76], [-0.48, 0.32], [-0.48, 0.60], [-0.28, 0.58], [-0.17, 0.46],
    [-0.13, 0.26],
  ]

  // Curved side branch attached cleanly to the straight stem outer face (x = -0.12).
  const comboLeftArm: readonly (readonly [number, number])[] = [
    [-0.12, -0.58], [-0.12, -0.06], [-0.21, 0.16], [-0.36, 0.28], [-0.54, 0.32],
    [-0.54, 0.56], [-1.14, 0.16], [-0.54, -0.24], [-0.54, 0.00], [-0.36, -0.02], [-0.22, -0.18],
  ]

  if (hasS) {
    const out: Array<readonly (readonly [number, number])[]> = [straightFull]
    if (hasL) out.push(comboLeftArm)
    if (hasR) out.push(mirror(comboLeftArm))
    return out
  }
  if (hasL && hasR) return [splitStem, splitLeftArm, mirror(splitLeftArm)]
  if (hasL) return [pureLeft]
  if (hasR) return [mirror(pureLeft)]
  return [straightFull]
}

/** Flat painted GB 5768.3 directional arrow, local +Y forward, +X driver's right (§9.5). */
export function roadArrowMarking(
  material: THREE.Material,
  turns: readonly RoadTurn[],
  x: number,
  y: number,
  z: number,
  axis: boolean,
  sign: number,
  scale = 1,
  angleRad?: number,
): THREE.Mesh {
  const vertices: number[] = []
  const uvs: number[] = []
  for (const points of roadArrowPolygons(turns)) {
    const contour = points.map(([px, py]) => new THREE.Vector2(px * scale, py * scale))
    for (const face of THREE.ShapeUtils.triangulateShape(contour, [])) {
      for (const i of face) {
        const pt = contour[i]!
        vertices.push(pt.x, pt.y, 0)
        uvs.push((x + pt.x) / ROAD_PAINT_TILE_METRES, (y + pt.y) / ROAD_PAINT_TILE_METRES)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'road-direction-arrow'
  mesh.position.set(x, y, z)
  mesh.rotation.z = angleRad !== undefined ? angleRad : (axis ? (sign > 0 ? 0 : Math.PI) : (sign > 0 ? -Math.PI / 2 : Math.PI / 2))
  return mesh
}

/**
 * GB 5768.3 crosswalk advance warning diamond (人行横道预告标线 ◇):
 * 2.80 m × 1.16 m hollow white rhombus aligned along travel direction.
 */
export function roadWarningDiamondMarking(
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  axis: boolean,
  sign: number,
  scale = 1,
  angleRad?: number,
): THREE.Mesh {
  const outer: readonly (readonly [number, number])[] = [
    [0, 1.40], [0.58, 0], [0, -1.40], [-0.58, 0],
  ]
  const inner: readonly (readonly [number, number])[] = [
    [0, 0.96], [0.39, 0], [0, -0.96], [-0.39, 0],
  ]
  const vertices: number[] = []
  const uvs: number[] = []
  const push = (pt: readonly [number, number]) => {
    const px = pt[0] * scale, py = pt[1] * scale
    vertices.push(px, py, 0)
    uvs.push((x + px) / ROAD_PAINT_TILE_METRES, (y + py) / ROAD_PAINT_TILE_METRES)
  }
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4
    // Winding CCW looking from +Z: outer[i] -> inner[i] -> inner[n] and outer[i] -> inner[n] -> outer[n].
    const o0 = outer[i]!, o1 = outer[n]!, i0 = inner[i]!, i1 = inner[n]!
    push(o0); push(i0); push(i1)
    push(o0); push(i1); push(o1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'road-warning-diamond'
  mesh.position.set(x, y, z)
  mesh.rotation.z = angleRad !== undefined ? angleRad : (axis ? (sign > 0 ? 0 : Math.PI) : (sign > 0 ? -Math.PI / 2 : Math.PI / 2))
  return mesh
}
