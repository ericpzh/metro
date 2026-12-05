import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// One sheet with sloping groove walls, shared by the treads, risers and fixed landing plates.
// The solid box backs the relief and closes the sides below the grooves.
export function groovedPlate(length: number, width: number, thickness: number, relief: number, pitch = 0.023): THREE.BufferGeometry {
  const count = Math.max(1, Math.round(width / pitch))
  const spacing = width / count
  const x = length / 2
  const rows = [[0, 0], [0.55, 0], [0.73, -relief], [0.84, -relief], [1, 0]]
  const vertices: number[] = []
  const uvs: number[] = []
  const vertex = (along: number, across: number, height: number) => {
    vertices.push(along, across, height)
    uvs.push(along / length + 0.5, across / width + 0.5)
  }
  for (let rib = 0; rib < count; rib++) {
    const y = -width / 2 + rib * spacing
    for (let i = 1; i < rows.length; i++) {
      const [start, top] = rows[i - 1]
      const [end, bottom] = rows[i]
      const a = y + start * spacing, b = y + end * spacing
      vertex(-x, a, top); vertex(x, a, top); vertex(x, b, bottom)
      vertex(-x, a, top); vertex(x, b, bottom); vertex(-x, b, bottom)
    }
  }
  const surface = new THREE.BufferGeometry()
  surface.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  surface.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  surface.computeVertexNormals()
  const solid = new THREE.BoxGeometry(length, width, thickness - relief - 0.0005)
    .translate(0, 0, -(thickness + relief + 0.0005) / 2)
  const backing = solid.toNonIndexed()
  const geometry = mergeGeometries([backing, surface])
  solid.dispose()
  backing.dispose()
  surface.dispose()
  return geometry
}

export const RAMP_NEWEL_RADIUS = 0.5
export const RAMP_NEWEL_ARC_SEGMENTS = 36

function sideExtrusion(outline: readonly (readonly [number, number])[], width: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)))
  return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false })
    .translate(0, 0, -width / 2).rotateX(Math.PI / 2)
}

/** Upper edge shared by the formed skirt and the stair-side filler. */
export function rampSkirtCrown(length: number): ReadonlyArray<readonly [number, number]> {
  return [[0, 0.07], [0.14, 0.18], [0.42, 0.27], [length - 0.42, 0.27], [length - 0.14, 0.18], [length, 0.07]]
}

/** Brake-formed skirting with turned-down ends where the newel covers begin. */
export function skirtGeometry(length: number, width: number): THREE.BufferGeometry {
  return sideExtrusion([
    [0, -0.29], [length, -0.29], ...[...rampSkirtCrown(length)].reverse(),
  ], width)
}

export function newelShoeGeometry(length: number, end: -1 | 1): THREE.BufferGeometry {
  const seat = end < 0 ? 0 : length
  return sideExtrusion([
    [-0.29, -0.045], [0.20, -0.045], [0.22, 0.19], [0.12, 0.155], [-0.24, 0.075],
    [-0.29, 0.026],
  ].map(([x, z]) => [seat - end * x, z]), 0.13)
}

/** Recessed panel joints and the dark kick strip immediately beside the steps. */
export function skirtDetailsGeometry(length: number, skirtWidth: number, trussCentre: number, sign: number, steelPanel: boolean): THREE.BufferGeometry {
  const detailBox = (dx: number, dy: number, dz: number, x: number, y: number, z: number): THREE.BufferGeometry => {
    const box = new THREE.BoxGeometry(dx, dy, dz).translate(x, y, z)
    const geometry = box.toNonIndexed()
    box.dispose()
    return geometry
  }
  const boxes = [
    detailBox(length - 0.52, 0.004, 0.028, length / 2, -sign * (skirtWidth / 2 + 0.001), 0.09),
    detailBox(length - 0.55, 0.004, 0.011, length / 2, sign * (skirtWidth / 2 + 0.001), -0.18),
    detailBox(length - 0.65, 0.004, 0.012, length / 2, sign * (skirtWidth / 2 - 0.029), trussCentre - 0.12),
  ]
  const count = Math.ceil(length / 1.7)
  for (let i = 1; i < count; i++) {
    const x = i * length / count
    boxes.push(detailBox(0.007, 0.004, 0.43, x, sign * (skirtWidth / 2 + 0.001), 0.014))
    boxes.push(detailBox(0.006, 0.004, 0.25, x, sign * (skirtWidth / 2 - 0.029), trussCentre - 0.025))
    if (steelPanel) boxes.push(detailBox(0.008, 0.015, 0.74, x, 0.015 * sign, 0.61))
  }
  const detail = mergeGeometries(boxes)
  for (const geometry of boxes) geometry.dispose()
  return detail
}


// Sample the newel return from its base to the handrail crown.
function newel(x: number, angle: number): THREE.Vector2 {
  return new THREE.Vector2(x + RAMP_NEWEL_RADIUS * Math.cos(angle), RAMP_NEWEL_RADIUS * (1 + Math.sin(angle)))
}

/** Each pane is a closed solid with its own end faces at the expansion joints. */
export function balustradeGeometry(length: number, detail: boolean): THREE.BufferGeometry {
  const count = detail ? Math.max(1, Math.ceil(length / 1.7)) : 1
  const segments = detail ? RAMP_NEWEL_ARC_SEGMENTS : 2
  const panels: THREE.BufferGeometry[] = []
  for (let i = 0; i < count; i++) {
    const start = length * i / count
    const end = length * (i + 1) / count
    const outline = new THREE.Shape()
    const left = start + (i > 0 ? 0.005 : 0)
    const right = end - (i + 1 < count ? 0.005 : 0)
    outline.moveTo(left, 0)
    outline.lineTo(right, 0)
    if (i === count - 1) {
      for (let k = 1; k <= segments; k++) {
        const point = newel(length, -Math.PI / 2 + Math.PI * k / segments)
        outline.lineTo(point.x, point.y)
      }
    } else outline.lineTo(right, 1)
    outline.lineTo(left, 1)
    if (i === 0) {
      for (let k = 1; k < segments; k++) {
        const point = newel(0, Math.PI / 2 + Math.PI * k / segments)
        outline.lineTo(point.x, point.y)
      }
    }
    outline.closePath()
    panels.push(new THREE.ExtrudeGeometry(outline, { depth: 0.024, bevelEnabled: false })
      .translate(0, 0, -0.012).rotateX(Math.PI / 2))
  }
  const geometry = mergeGeometries(panels)
  for (const panel of panels) panel.dispose()
  return geometry
}

/** A continuous molded belt with a broad crown and rounded shoulders. */
export function handrailGeometry(length: number, detail: boolean, guide = false): THREE.BufferGeometry {
  const arcs = detail ? RAMP_NEWEL_ARC_SEGMENTS : 2
  const radial = detail ? 12 : 4
  const width = guide ? 0.075 : 0.102
  const depth = guide ? 0.022 : 0.060
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (let i = 0; i <= 2 * arcs + 1; i++) {
    const left = i <= arcs
    const angle = left ? 1.5 * Math.PI - Math.PI * i / arcs : 0.5 * Math.PI - Math.PI * (i - arcs - 1) / arcs
    const point = newel(left ? 0 : length, angle)
    const nx = Math.cos(angle), nz = Math.sin(angle)
    for (let j = 0; j < radial; j++) {
      const v = 2 * Math.PI * j / radial
      const a = Math.cos(v), b = Math.sin(v)
      const radius = Math.sign(a) * Math.sqrt(Math.abs(a)) * depth / 2 - (guide ? 0.032 : 0)
      const across = Math.sign(b) * Math.sqrt(Math.abs(b)) * width / 2
      positions.push(point.x + nx * radius, across, point.y + nz * radius)
      uvs.push(point.x, j / radial)
      const normalA = Math.sign(a) * Math.abs(a) ** 1.5 / depth
      const normalB = Math.sign(b) * Math.abs(b) ** 1.5 / width
      const normalLength = Math.hypot(normalA, normalB)
      normals.push(nx * normalA / normalLength, normalB / normalLength, nz * normalA / normalLength)
      if (i === 0) continue
      const curr = i * radial + j, next = i * radial + (j + 1) % radial
      indices.push(curr - radial, curr, next, curr - radial, next, next - radial)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  return geometry
}
