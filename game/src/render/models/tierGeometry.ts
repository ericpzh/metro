import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { ModelDetail } from '../detailPolicy.ts'

function readDefaultDetail(): ModelDetail {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.METRO_MODEL_DETAIL
  return env === 'low' || env === 'balanced' || env === 'high' ? env : 'high'
}

let activeDetail: ModelDetail = readDefaultDetail()

/** Currently active independent model detail tier during synchronous model construction. */
export function currentModelDetail(): ModelDetail {
  return activeDetail
}

/** Run `fn` with `detail` bound as the active independent model detail tier. */
export function withModelDetail<T>(detail: ModelDetail | undefined, fn: () => T): T {
  const previous = activeDetail
  activeDetail = detail ?? readDefaultDetail()
  try {
    return fn()
  } finally {
    activeDetail = previous
  }
}

export function isHighDetail(detail: ModelDetail = activeDetail): boolean {
  return detail === 'high'
}

export function isBalancedDetail(detail: ModelDetail = activeDetail): boolean {
  return detail === 'balanced'
}

export function isLowDetail(detail: ModelDetail = activeDetail): boolean {
  return detail === 'low'
}

export function atLeastBalanced(detail: ModelDetail = activeDetail): boolean {
  return detail !== 'low'
}

export function tierSegments(high: number, balanced: number, low: number, detail: ModelDetail = activeDetail): number {
  return detail === 'high' ? high : detail === 'balanced' ? balanced : low
}

export function tierValue<T>(high: T, balanced: T, low: T, detail: ModelDetail = activeDetail): T {
  return detail === 'high' ? high : detail === 'balanced' ? balanced : low
}

/** Direct single-tier rounded box: bevelled in High, crisp box in Balanced, slimmed box in Low. */
export function tierRoundedBoxGeometry(
  w: number,
  h: number,
  d: number,
  segments = 1,
  radius = 0.01,
  detail: ModelDetail = activeDetail,
): THREE.BufferGeometry {
  if (detail === 'high') return new RoundedBoxGeometry(w, h, d, segments, radius)
  if (detail === 'balanced') return new THREE.BoxGeometry(w, h, d)
  return tierBoxGeometry(w, h, d, 'low')
}

/**
 * Direct single-tier box: full 6-face box in High/Balanced; in Low drops narrow
 * sheet edges or slender rod end caps without first allocating a higher-detail model.
 */
export function tierBoxGeometry(
  w: number,
  h: number,
  d: number,
  detail: ModelDetail = activeDetail,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d)
  if (detail !== 'low') return geometry
  const axes = [
    { size: w, axis: 0 },
    { size: h, axis: 1 },
    { size: d, axis: 2 },
  ].sort((a, b) => a.size - b.size)
  const sheet = axes[0].size <= axes[1].size * 0.25
  const axis = sheet ? axes[0].axis : axes[2].axis
  // BoxGeometry face order: +x (0..5), -x (6..11), +y (12..17), -y (18..23), +z (24..29), -z (30..35)
  const offset = axis * 12
  const indices = geometry.index!.array
  if (sheet) {
    geometry.setIndex(Array.from(indices.slice(offset, offset + 12)))
  } else {
    geometry.setIndex([...indices.slice(0, offset), ...indices.slice(offset + 12)])
  }
  geometry.clearGroups()
  return geometry
}

/**
 * Direct single-tier thin panel: full 6-face box in High/Balanced; in Low keeps
 * only the broad face(s) along `axis` (4 tris double-faced, or 2 tris single-faced).
 */
export function tierPanelGeometry(
  w: number,
  h: number,
  d: number,
  axis: 'x' | 'y' | 'z' = 'y',
  detail: ModelDetail = activeDetail,
  sign?: -1 | 1,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d)
  if (detail !== 'low') return geometry
  const offset = axis === 'x' ? 0 : axis === 'y' ? 12 : 24
  const start = sign === -1 ? offset + 6 : offset
  const count = sign === undefined ? 12 : 6
  geometry.setIndex(Array.from(geometry.index!.array.slice(start, start + count)))
  geometry.clearGroups()
  return geometry
}

/**
 * Direct single-tier structural beam: full 6-face box in High/Balanced; in Low
 * omits the two hidden end caps along `axis` (8 tris instead of 12).
 */
export function tierBeamGeometry(
  w: number,
  h: number,
  d: number,
  axis: 'x' | 'y' | 'z',
  detail: ModelDetail = activeDetail,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d)
  if (detail !== 'low') return geometry
  const offset = axis === 'x' ? 0 : axis === 'y' ? 12 : 24
  const indices = geometry.index!.array
  geometry.setIndex([...indices.slice(0, offset), ...indices.slice(offset + 12)])
  geometry.clearGroups()
  return geometry
}

/**
 * Direct single-tier slender rod/bar/post: full 6-face box in High/Balanced; in
 * Low emits a 3-sided open prism (6 tris) fitted to the exact `(w, h, d)` bounds
 * along `axis` so it remains visible from every viewing direction.
 */
export function tierRodGeometry(
  w: number,
  h: number,
  d: number,
  axis: 'x' | 'y' | 'z',
  detail: ModelDetail = activeDetail,
): THREE.BufferGeometry {
  if (detail !== 'low') return new THREE.BoxGeometry(w, h, d)
  const low = new THREE.CylinderGeometry(1, 1, 1, 3, 1, true)
  if (axis === 'x') low.rotateZ(Math.PI / 2)
  else if (axis === 'z') low.rotateX(Math.PI / 2)
  low.computeBoundingBox()
  const bounds = low.boundingBox!
  const extent = bounds.getSize(new THREE.Vector3())
  const centre = bounds.getCenter(new THREE.Vector3())
  low.translate(-centre.x, -centre.y, -centre.z)
  low.scale(w / extent.x, h / extent.y, d / extent.z)
  low.computeVertexNormals()
  low.computeBoundingBox()
  low.computeBoundingSphere()
  return low
}

/** Direct single-tier cylinder using tier-appropriate radial segments. */
export function tierCylinderGeometry(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  highSegments: number,
  balancedSegments = Math.max(6, Math.round(highSegments * 0.5)),
  lowSegments = 3,
  openEndedInLow = false,
  detail: ModelDetail = activeDetail,
): THREE.BufferGeometry {
  const radial = tierSegments(highSegments, balancedSegments, lowSegments, detail)
  return new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radial, 1, detail === 'low' && openEndedInLow)
}

/** Direct single-tier tube along a curve using tier-appropriate tubular and radial segments. */
export function tierTubeGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  highTubular: number,
  radius: number,
  highRadial = 8,
  closed = false,
  detail: ModelDetail = activeDetail,
): THREE.BufferGeometry {
  const tubular = tierSegments(
    highTubular,
    Math.max(4, Math.round(highTubular * 0.55)),
    Math.max(3, Math.round(highTubular * 0.35)),
    detail,
  )
  const radial = tierSegments(highRadial, Math.max(4, Math.round(highRadial * 0.5)), 3, detail)
  return new THREE.TubeGeometry(curve, tubular, radius, radial, closed)
}

/** Direct two-sided flat strips in local coordinates, used for clean Low skins. */
export function tierPanelStripGeometry(quads: readonly (readonly THREE.Vector3[])[]): THREE.BufferGeometry {
  const positions: number[] = []
  const uv: number[] = []
  for (const quad of quads) {
    for (const i of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) {
      positions.push(quad[i].x, quad[i].y, quad[i].z)
      uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  return geo
}
