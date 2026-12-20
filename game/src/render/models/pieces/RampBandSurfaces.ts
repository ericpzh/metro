import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ESCALATOR_SURFACE_CLEARANCE } from '../../../sim/constants.ts'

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
export function skirtGeometry(length: number, width: number, plinthOffsetY?: number): THREE.BufferGeometry {
  const inset = Math.min(ESCALATOR_SURFACE_CLEARANCE, length * 0.1)
  const crown = rampSkirtCrown(length).map(([x, z]): readonly [number, number] => [
    x === 0 ? inset : x === length ? length - inset : x,
    z,
  ])
  const base = sideExtrusion([
    [inset, -0.29], [length - inset, -0.29], ...[...crown].reverse(),
  ], width)
  if (plinthOffsetY === undefined) return base
  const plinth = balustradePlinthGeometry(length).translate(0, plinthOffsetY, 0)
  const merged = mergeGeometries([base, plinth])
  base.dispose()
  plinth.dispose()
  return merged
}

export function newelShoeGeometry(length: number, end: -1 | 1, width = 0.13): THREE.BufferGeometry {
  const seat = end < 0 ? 0 : length
  return sideExtrusion([
    [-0.29, -0.045], [0.20, -0.045], [0.22, 0.19], [0.12, 0.155], [-0.24, 0.075],
    [-0.29, 0.026],
  ].map(([x, z]) => [seat - end * x, z]), width)
}

/** Brushed-stainless balustrade clamping rail seated atop a thickened wide-escalator deck. */
export function balustradePlinthGeometry(length: number, width = 0.076): THREE.BufferGeometry {
  const full = rampSkirtCrown(length)
  const crown = length > 0.35 ? full.slice(1, -1) : full
  return sideExtrusion([
    ...crown.map(([x, z]): readonly [number, number] => [x, z - 0.004]),
    ...[...crown].reverse().map(([x, z]): readonly [number, number] => [x, z + 0.032]),
  ], width)
}

/** Recessed panel joints and the dark kick strip immediately beside the steps. */
export function skirtDetailsGeometry(
  length: number,
  skirtWidth: number,
  trussCentre: number,
  sign: number,
  steelPanel: boolean,
  railLocalY = 0.01 * sign,
): THREE.BufferGeometry {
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
  const wideDeck = skirtWidth > 0.25
  if (wideDeck && length > 0.96) {
    boxes.push(detailBox(length - 0.88, 0.007, 0.003, length / 2, sign * (skirtWidth / 2 - 0.025), 0.271))
  }
  const outerDeckStart = railLocalY + sign * 0.040
  const outerDeckEnd = sign * (skirtWidth / 2 - 0.004)
  const outerDeckSpan = Math.abs(outerDeckEnd - outerDeckStart)
  const outerDeckMid = (outerDeckStart + outerDeckEnd) / 2
  const count = Math.ceil(length / 1.7)
  for (let i = 1; i < count; i++) {
    const x = i * length / count
    boxes.push(detailBox(0.007, 0.004, 0.43, x, sign * (skirtWidth / 2 + 0.001), 0.014))
    boxes.push(detailBox(0.006, 0.004, 0.25, x, sign * (skirtWidth / 2 - 0.029), trussCentre - 0.025))
    if (wideDeck && x > 0.45 && x < length - 0.45 && outerDeckSpan > 0.04) {
      boxes.push(detailBox(0.007, outerDeckSpan, 0.003, x, outerDeckMid, 0.271))
    }
    if (steelPanel) boxes.push(detailBox(0.008, 0.015, 0.74, x, railLocalY + 0.005 * sign, 0.61))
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

function detailBoxGeo(dx: number, dy: number, dz: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(dx, dy, dz).translate(x, y, z)
  const geo = box.toNonIndexed()
  box.dispose()
  return geo
}

/**
 * Subtle recessed cladding panel seams along an escalator/walkway truss soffit,
 * aligned with the balustrade/skirt panel joints (`Math.ceil(length / 1.7)`).
 */
export function trussUndersideSeamsGeometry(
  length: number,
  width: number,
  trussCentre: number,
  trussDepth: number,
): THREE.BufferGeometry | null {
  const seams: THREE.BufferGeometry[] = []
  const zBot = trussCentre - trussDepth / 2
  const usableLen = Math.max(0.2, length - 0.16)

  // Slim longitudinal shadow-gap reveals near both bottom edges.
  for (const s of [-1, 1]) {
    seams.push(detailBoxGeo(usableLen, 0.012, 0.004, length / 2, s * (width / 2 - 0.022), zBot - 0.002))
  }

  // Subtle central seam on wide escalators.
  if (width >= 1.5) {
    seams.push(detailBoxGeo(usableLen, 0.010, 0.004, length / 2, 0, zBot - 0.002))
  }

  // Transverse cladding panel joints aligned with the side-skirt joints.
  const panels = Math.max(2, Math.ceil(length / 1.7))
  for (let i = 1; i < panels; i++) {
    const x = (i * length) / panels
    seams.push(detailBoxGeo(0.010, Math.max(0.06, width - 0.04), 0.004, x, 0, zBot - 0.002))
  }

  if (!seams.length) return null
  const merged = mergeGeometries(seams)
  for (const g of seams) g.dispose()
  return merged
}

/**
 * Subtle recessed architectural cladding panel seams for the escalator undercroft:
 * a clean base shadow-gap skirting reveal, vertical side-flank panel joints,
 * and a flush recessed service-panel seam outline on the vertical rear face.
 */
export function undercroftSeamsGeometry(
  foot: number,
  end: number,
  top: number,
  slope: number,
  rampFoot: number,
  insetWidth: number,
): THREE.BufferGeometry | null {
  const seams: THREE.BufferGeometry[] = []
  const halfZ = insetWidth / 2
  const spanX = end - foot
  if (spanX < 0.15 || top < 0.12) return null

  const revealY = Math.min(0.09, top * 0.30)
  const sideProud = 0.003 // strictly inside ESCALATOR_SURFACE_CLEARANCE (0.005 m)

  // Base shadow-gap skirting reveal wrapping rear face and both side flanks.
  seams.push(detailBoxGeo(0.004, 0.010, insetWidth, end + 0.002, revealY, 0))
  const sideStart = Math.min(end - 0.05, foot + revealY / slope + 0.04)
  const sideLen = end - sideStart
  if (sideLen > 0.08) {
    for (const s of [-1, 1]) {
      seams.push(detailBoxGeo(sideLen, 0.010, sideProud, sideStart + sideLen / 2, revealY, s * (halfZ + sideProud / 2)))
    }
  }

  // Flush recessed access-panel seam outline on the vertical rear face (`X = end`).
  if (top >= 0.40 && insetWidth >= 0.46) {
    const panelH = Math.min(0.62, top - revealY - 0.14)
    const panelW = Math.min(0.58, insetWidth - 0.18)
    if (panelH >= 0.22 && panelW >= 0.24) {
      const baseY = revealY + 0.06
      const cy = baseY + panelH / 2
      const line = 0.009
      seams.push(
        detailBoxGeo(0.004, line, panelW, end + 0.002, baseY, 0),
        detailBoxGeo(0.004, line, panelW, end + 0.002, baseY + panelH, 0),
        detailBoxGeo(0.004, panelH, line, end + 0.002, cy, -panelW / 2),
        detailBoxGeo(0.004, panelH, line, end + 0.002, cy, panelW / 2),
      )
      // Subtle centre seam on wide escalators.
      if (insetWidth >= 1.5) {
        seams.push(detailBoxGeo(0.004, panelH, line, end + 0.002, cy, 0))
      }
    }
  }

  // Vertical cladding panel joints on the triangular side flanks.
  for (const s of [-1, 1]) {
    const zSurf = s * (halfZ + sideProud / 2)
    for (let x = end - 0.85; x > foot + 0.35; x -= 0.85) {
      const h = x * slope - rampFoot - 0.02
      if (h <= revealY + 0.08) break
      const segH = h - revealY
      seams.push(detailBoxGeo(0.010, segH, sideProud, x, revealY + segH / 2, zSurf))
    }
  }

  if (!seams.length) return null
  const merged = mergeGeometries(seams)
  for (const g of seams) g.dispose()
  return merged
}
